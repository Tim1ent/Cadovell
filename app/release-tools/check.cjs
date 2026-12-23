const {execFileSync}=require('node:child_process'),fs=require('fs'),path=require('path')
process.chdir(path.resolve(__dirname,'..'))
const files=execFileSync('git',['ls-files','-z','--cached','--others','--exclude-standard']).toString().split('\0').filter(Boolean)
let size=0,errors=0
for(const f of files){
 const info=fs.lstatSync(f);size+=info.size
 const bad=reason=>{errors++;console.error(reason,f)}
 if(info.isSymbolicLink()||info.size>=100*1024*1024)bad('File type or size')
 if(/(^|\/)(\.local|\.wrangler|\.env[^/]*|node_modules|beta[\w-]*|\.openai|stage|dist|site\/media|AGENTS\.md)(\/|$)|\.(exe|zip|mp4|log|sqlite|key|pem|har|pfx|mp3)$/i.test(f))bad('Private or binary artifact')
 const bytes=fs.readFileSync(f)
 if(/(?:^|\/)(?:cookies?|login data|local state|preferences(?=$)|history|credentials|id_rsa|id_ed25519)(?:\.|$)/i.test(f)||/\.(?:db|p12|dmp|bak|session|pfx|7z|rar|h5|pt|whl)$/i.test(f))bad('Sensitive filename')
 if(/(?:[A-Z]:[\\/]+Users[\\/]+\d{4,}|-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----\s+[A-Za-z0-9+/]{30}|(?:MUSIC_U|MUSIC_A|qqmusic_key|qm_keyst)=[a-zA-Z0-9%_-]{24,}|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|sk-[A-Za-z0-9_-]{32,}|gh[opusr]_[a-zA-Z0-9]{36})/.test(bytes.toString('latin1')))bad('Potential credential or profile')
 if(!/\.(?:js|jsx|mjs|cjs|json|txt|md|ps1|py|html|yml|cs|css|sql|svg|xml|yaml|sh)$/i.test(f))continue
 const data=fs.readFileSync(f,'utf8')
 if(/-----BEGIN (?:RSA |EC )?PRIVATE KEY-----\s+[A-Za-z0-9+/]{40}|github_pat_[a-zA-Z0-9_]{60}|ghp_\w{34}|(?<![A-Za-z0-9+/])MIIE[A-Za-z0-9+/]{1100}|[A-Z]:[\\\/]+Users[\\\/]+\d+|appgprj_[a-z0-9]{18,}/.test(data))bad('Review content')
}
console.log(files.length,'files',size,'bytes',errors,'findings')
if(errors)process.exitCode=1


