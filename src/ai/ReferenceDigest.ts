import * as crypto from 'crypto';

/** Only explicitly reviewed UTF-8 text digests permit CRLF/LF equivalence. */
export function sha256Lf(bytes:Buffer):string | undefined
{
    const text = bytes.toString('utf8');
    if(text.includes('\0') || !Buffer.from(text,'utf8').equals(bytes)) { return; }
    return crypto.createHash('sha256').update(text.replace(/\r\n/g,'\n'),'utf8').digest('hex');
}
