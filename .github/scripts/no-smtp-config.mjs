// Without Gmail secrets, push the auth settings (code email template etc.)
// but leave Supabase's built-in email in place: drop the smtp block and keep
// the built-in sender's hourly limit.
import fs from 'node:fs';
const p = 'supabase/config.jsonc';
let s = fs.readFileSync(p, 'utf8');
const before = s;
s = s.replace(/\n\s*"smtp": \{[\s\S]*?\n\s*\},\n/, '\n');
s = s.replace('"email_sent": 60,', '"email_sent": 2,');
if (s === before) throw new Error('smtp block not found');
fs.writeFileSync(p, s);
console.log('Using Supabase built-in email (SMTP secrets not set).');
