import { run, getPlatformSupport } from "@microsoft/mxc-sdk/v1";
import { dirname, join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
const temp=mkdtempSync(join(tmpdir(),"forge-host-"));
console.log(getPlatformSupport().availableMethods);
const env = Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(windir|systemroot|systemdrive|localappdata|userprofile|path|comspec|temp|tmp|pathext|appdata|programfiles)$/i.test(k)));
for (const [label,command] of [["cmd","cmd.exe /d /c echo ok"],["node",'"'+process.execPath+'" -e "console.log(42)"']]) {
  for (const [mode,opts] of Object.entries({
    default:{},
    console:{ui:{disable:false,clipboard:"none",allowInputInjection:false}},
    env:{environment:env},
    system:{environment:env,filesystem:{readwritePaths:[temp],readonlyPaths:[dirname(process.execPath),process.env.SystemRoot]}},
    network:{environment:env,network:{egress:{default:"deny",allow:[{to:[{cidr:"127.0.0.1/32"}],ports:[{protocol:"tcp",port:34561}]}]},ingress:{default:"allow",hostLoopback:"allow"}}},
  })) {
    try {
      const res=await run({command,timeoutMs:7000,workingDirectory:temp,containment:{type:"processcontainer"},filesystem:{readwritePaths:[temp],readonlyPaths:[dirname(process.execPath)]},...opts});
      console.log(label,mode,res.exitCode,res.stdout.slice(0,90),res.stderr.slice(0,120),res.warnings?.slice(0,3));
    } catch (e) {console.log(label,mode,e.message.slice(0,170));}
  }
}
rmSync(temp,{recursive:true,force:true});
