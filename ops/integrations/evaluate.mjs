import {readFileSync,mkdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const cwd=path.dirname(fileURLToPath(import.meta.url));
const dir=process.env.STELL_PROMPTFOO_DIR || path.join(cwd,'evaluation/node_modules/promptfoo');
const {bin,version}=JSON.parse(readFileSync(path.join(dir,'package.json'),'utf8'));
if(version!=='0.128.0') throw Error('Unexpected Promptfoo version');
const config=path.join(cwd,'reports/promptfoo');
mkdirSync(config,{recursive:true});
const env={};
for(const key of ['PATH','SystemRoot','TEMP','TMP','HOME','USERPROFILE','LOCALAPPDATA','APPDATA','VIRTUAL_ENV','PROMPTFOO_PYTHON','ComSpec'])
  if(process.env[key])env[key]=process.env[key];
Object.assign(env,{PYTHONUTF8:'1',PROMPTFOO_CONFIG_DIR:config,PROMPTFOO_DISABLE_TELEMETRY:'1',
  PROMPTFOO_DISABLE_UPDATE:'1',PROMPTFOO_DISABLE_VERSION_CHECK:'1',PROMPTFOO_DISABLE_CLOUD:'1',
  PROMPTFOO_DISABLE_REMOTE_GENERATION:'1'});
const result=spawnSync(process.execPath,[path.join(dir,typeof bin==='string'?bin:bin.promptfoo),
  'eval','-c','promptfooconfig.yaml','--no-cache','--no-write','-j','1'],{cwd,env,stdio:'inherit'});
if(result.error)throw result.error;
process.exitCode=result.status??1;
