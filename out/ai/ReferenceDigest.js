"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sha256Lf = sha256Lf;
const crypto = require("crypto");
/** Only explicitly reviewed UTF-8 text digests permit CRLF/LF equivalence. */
function sha256Lf(bytes) {
    const text = bytes.toString('utf8');
    if (text.includes('\0') || !Buffer.from(text, 'utf8').equals(bytes)) {
        return;
    }
    return crypto.createHash('sha256').update(text.replace(/\r\n/g, '\n'), 'utf8').digest('hex');
}
//# sourceMappingURL=ReferenceDigest.js.map