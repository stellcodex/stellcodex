import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'owner-chat'))
from stell_technical import technical

def call_api(prompt, options, context):
    return {'output':technical(prompt) or 'UNSUPPORTED'}
