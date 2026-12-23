// node tools/pack-congress.mjs report.json < password-file
// Keep both inputs outside public/ and the password outside version control.
import {readFileSync, writeFileSync} from 'node:fs';
import {createCipheriv,createDecipheriv,pbkdf2Sync,randomBytes} from 'node:crypto';
import {gzipSync} from 'node:zlib';
const vault=JSON.parse(readFileSync('public/assets/flag.json'));
const decode=s=>Buffer.from(s,'base64');
const key=pbkdf2Sync(readFileSync(0,'utf8').trim(),decode(vault.salt),vault.iterations,32,'sha256');
const check=createDecipheriv('aes-256-gcm',key,decode(vault.iv));
const old=decode(vault.content);
check.setAuthTag(old.subarray(-16));
check.update(old.subarray(0,-16));
check.final();
const iv=randomBytes(12);
const cipher=createCipheriv('aes-256-gcm',key,iv);
const compressed=gzipSync(readFileSync(process.argv[2]),{level:9});
writeFileSync('public/assets/rolls.bin',Buffer.concat([iv,cipher.update(compressed),cipher.final(),cipher.getAuthTag()]));
