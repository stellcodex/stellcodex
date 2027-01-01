"""Check staged content before publication. Only lockfiles go into the SBOM workspace."""
from pathlib import Path
import tempfile, subprocess as sp, os, json
here=Path(__file__).resolve().parent
root=here.parents[1]
reports=here/'reports'
reports.mkdir(exist_ok=True)
def git(*args):
    return sp.check_output(['git',*args],cwd=root)
diff=git('diff','--cached','--no-ext-diff','--no-textconv','--no-color','--diff-filter=ACMR')
if not diff: raise SystemExit('Stage intended changes first')
sp.run(['gitleaks','stdin','--redact=100','--no-banner','--no-color'],cwd=root,input=diff,check=True)
files=['ops/integrations/evaluation/package.json','backend/requirements.txt','frontend/package-lock.json','ops/integrations/package-lock.json','ops/integrations/requirements.txt']
with tempfile.TemporaryDirectory() as folder:
    for f in files:
        path=Path(folder)/f
        path.parent.mkdir(parents=True,exist_ok=True)
        path.write_bytes(git('show',':'+f))
    out=reports/'sbom.cdx.json'
    sp.run(['syft','scan','dir:'+folder,'--source-name','stell-dependencies','-o','cyclonedx-json='+str(out)],env={**os.environ,'SYFT_CHECK_FOR_APP_UPDATE':'false'},check=True)
    count=len(json.loads(out.read_bytes())['components'])
    if not count:raise SystemExit('No dependencies found')
    print('Gitleaks passed. Syft components:',count)
