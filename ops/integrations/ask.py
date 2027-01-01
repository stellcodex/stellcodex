"""Single-document local retrieval for an operator. No network model or database."""
from pathlib import Path
import json, os, subprocess, sys, unicodedata, zipfile
here=Path(__file__).resolve().parent
sys.path.insert(0,str(here.parent/'owner-chat'))
from stell_technical import technical
os.environ['HF_HUB_OFFLINE']='1'
os.environ['DO_NOT_TRACK']='1'

def answer(path,q):
    exact=technical(q)
    if exact: return {'method':'stell_technical','answer':exact}
    from docling.document_converter import DocumentConverter
    from docling.datamodel.base_models import InputFormat
    if path.suffix.lower()!='.docx' or not path.is_file() or path.stat().st_size>8_000_000:
        raise ValueError('Local DOCX only, up to 8 MB')
    with zipfile.ZipFile(path) as z:
        if sum(i.file_size for i in z.infolist())>40_000_000: raise ValueError('DOCX too large')
    doc=DocumentConverter(allowed_formats=[InputFormat.DOCX]).convert(path).document
    text=doc.export_to_markdown()
    parts=[s[i:i+650] for s in text.splitlines() if s.strip() for i in range(0,len(s),650) if s[i:i+650].strip()]
    if not parts or len(parts)>1500: raise ValueError('Need 1 to 1500 nonempty passages')
    data=json.dumps(dict(question=q,passages=parts)).encode()
    proc=subprocess.run(['node',str(here/'knowledge.mjs')],input=data,stdout=subprocess.PIPE,timeout=90,check=True)
    def tokens(s):
        import re
        return set(re.findall(r'\w+',unicodedata.normalize('NFC',s).replace('I','ı').replace('İ','i').lower()))
    hits=[dict(fragment=h['id']+1,text=parts[h['id']],score=round(h['score'],3)) for h in json.loads(proc.stdout) if tokens(parts[h['id']]) & tokens(q)]
    return dict(method='Docling + pgvector',source=path.name,excerpts=hits)
if __name__=='__main__':
    sys.stdout.reconfigure(encoding='utf8')
    print(json.dumps(answer(Path(sys.argv[1]),sys.argv[2]),ensure_ascii=False,indent=2))
