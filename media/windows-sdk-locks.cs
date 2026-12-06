using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

public static class WowCubeSdkLocks
{
    public sealed class App
    {
        public int Pid { get; set; }
        public string Name { get; set; }
    }

    // SystemExtendedHandleInformation is a best-effort diagnostic. Only duplicate
    // disk handles from processes in the current Windows session, without elevation.
    [StructLayout(LayoutKind.Sequential)]
    private struct HandleEntry
    {
        public IntPtr Object;
        public IntPtr ProcessId;
        public IntPtr Handle;
        public uint Access;
        public ushort BacktraceIndex;
        public ushort Type;
        public uint Attributes;
        public uint Reserved;
    }

    private const int ExtendedHandles = 64;
    private const int BufferTooSmall = unchecked((int)0xc0000004);
    private const uint DuplicateSameAccess = 2;
    private const uint ProcessDuplicateHandle = 0x40;
    private const uint DirectoryFlag = 0x02000000;
    private const uint OpenExisting = 3;
    private const uint ShareAll = 7;
    private const uint Disk = 1;
    private const uint OpenedPath = 8;
    private static readonly IntPtr InvalidHandle = new IntPtr(-1);

    [DllImport("ntdll.dll")]
    private static extern int NtQuerySystemInformation(int informationClass, IntPtr buffer, int size, out int actual);
    [DllImport("kernel32.dll")]
    private static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll")]
    private static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll")]
    private static extern bool DuplicateHandle(IntPtr owner, IntPtr original, IntPtr target,
        out IntPtr copy, uint access, bool inherit, uint options);
    [DllImport("kernel32.dll")]
    private static extern uint GetFileType(IntPtr handle);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr CreateFileW(string path, uint access, uint sharing,
        IntPtr security, uint mode, uint flags, IntPtr template);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern uint GetFinalPathNameByHandleW(IntPtr handle, StringBuilder output, uint size, uint flags);

    private static IntPtr Snapshot()
    {
        int size = 1024 * 1024;
        while (size <= 64 * 1024 * 1024)
        {
            var buffer = Marshal.AllocHGlobal(size);
            int required;
            int result = NtQuerySystemInformation(ExtendedHandles, buffer, size, out required);
            if (result == 0)
                return buffer;
            Marshal.FreeHGlobal(buffer);
            if (result != BufferTooSmall)
                throw new InvalidOperationException("Could not enumerate Windows file handles.");
            size = Math.Max(size * 2, required);
        }
        throw new InvalidOperationException("The Windows handle table exceeded the diagnostic limit.");
    }

    public static App[] Find(string sdk)
    {
        var marker = CreateFileW(sdk, 0, ShareAll, IntPtr.Zero, OpenExisting, DirectoryFlag, IntPtr.Zero);
        if (marker == InvalidHandle)
            throw new Win32Exception(Marshal.GetLastWin32Error());

        var snapshot = IntPtr.Zero;
        try
        {
            var buffer = new StringBuilder(32768);
            uint size = GetFinalPathNameByHandleW(marker, buffer, (uint)buffer.Capacity, 0);
            if (size == 0 || size >= buffer.Capacity)
                throw new InvalidOperationException("Could not resolve the SDK directory for the lock check.");
            var root = buffer.ToString().TrimEnd('\\');
            var prefix = root + "\\";
            int self;
            int session;
            using (var process = Process.GetCurrentProcess())
            {
                self = process.Id;
                session = process.SessionId;
            }

            snapshot = Snapshot();
            int count = checked((int)Marshal.ReadIntPtr(snapshot).ToInt64());
            int header = 2 * IntPtr.Size;
            int entrySize = Marshal.SizeOf(typeof(HandleEntry));
            int fileType = -1;
            for (int i = 0; i < count; i++)
            {
                var e = Marshal.PtrToStructure<HandleEntry>(IntPtr.Add(snapshot, header + i * entrySize));
                if (e.ProcessId.ToInt64() == self && e.Handle == marker)
                {
                    fileType = e.Type;
                    break;
                }
            }
            if (fileType < 0)
                throw new InvalidOperationException("Could not identify Windows file handles.");

            var candidates = new Dictionary<int, string>();
            foreach (var process in Process.GetProcesses())
            {
                using (process)
                {
                    try
                    {
                        if (process.Id != self && process.SessionId == session)
                            candidates[process.Id] = process.ProcessName;
                    }
                    catch (InvalidOperationException) { /* The process exited. */ }
                    catch (Win32Exception) { /* The session is inaccessible. */ }
                }
            }

            var matches = new List<App>();
            var owners = new Dictionary<int, IntPtr>();
            try
            {
                for (int i = 0; i < count; i++)
                {
                    var e = Marshal.PtrToStructure<HandleEntry>(IntPtr.Add(snapshot, header + i * entrySize));
                    if (e.Type != fileType)
                        continue;
                    int pid = e.ProcessId.ToInt32();
                    string name;
                    if (!candidates.TryGetValue(pid, out name))
                        continue;
                    IntPtr owner;
                    if (!owners.TryGetValue(pid, out owner))
                    {
                        owner = OpenProcess(ProcessDuplicateHandle, false, pid);
                        owners[pid] = owner;
                    }
                    IntPtr copy;
                    if (owner == IntPtr.Zero ||
                        !DuplicateHandle(owner, e.Handle, GetCurrentProcess(), out copy, 0, false, DuplicateSameAccess))
                        continue;
                    try
                    {
                        if (GetFileType(copy) != Disk)
                            continue;
                        buffer.Clear();
                        size = GetFinalPathNameByHandleW(copy, buffer, (uint)buffer.Capacity, OpenedPath);
                        if (size == 0 || size >= buffer.Capacity)
                            continue;
                        var openedPath = buffer.ToString().TrimEnd('\\');
                        if (openedPath.Equals(root, StringComparison.OrdinalIgnoreCase) ||
                            openedPath.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
                        {
                            matches.Add(new App { Pid = pid, Name = name });
                            candidates.Remove(pid);
                        }
                    }
                    finally { CloseHandle(copy); }
                }
            }
            finally
            {
                foreach (var owner in owners.Values)
                    if (owner != IntPtr.Zero) CloseHandle(owner);
            }
            return matches.ToArray();
        }
        finally
        {
            if (snapshot != IntPtr.Zero)
                Marshal.FreeHGlobal(snapshot);
            CloseHandle(marker);
        }
    }
}
