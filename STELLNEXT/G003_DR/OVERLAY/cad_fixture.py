"""Sentetik DXF: gerçek parser/renderer, S3 ve CAD RQ worker ile ölçülebilir 2D test."""
import hashlib
import json
import tempfile
from pathlib import Path
from app.core.config import settings
from app.core.storage import get_s3_client
from app.services.dxf import load_doc, manifest_from_doc, render_svg

def run():
    if settings.s3_endpoint_url!="http://minio:9000" or settings.s3_bucket!="g003-synthetic":
        raise RuntimeError("fixture storage only")
    s3=get_s3_client(settings);bucket=settings.s3_bucket
    raw=s3.get_object(Bucket=bucket,Key="fixtures/rectangle.dxf")["Body"].read()
    with tempfile.TemporaryDirectory(prefix="g003-dxf-") as tmp:
        p=Path(tmp)/"rectangle.dxf";p.write_bytes(raw)
        doc=load_doc(str(p));manifest=manifest_from_doc(doc);svg=render_svg(doc).encode()
    box=manifest["bbox"]
    result={"width":box["max_x"]-box["min_x"],"height":box["max_y"]-box["min_y"],"units":manifest["units"]["name"],"entities":manifest["entity_counts"],"source_sha256":hashlib.sha256(raw).hexdigest(),"svg_sha256":hashlib.sha256(svg).hexdigest()}
    s3.put_object(Bucket=bucket,Key="fixtures/rectangle.svg",Body=svg,ContentType="image/svg+xml")
    s3.put_object(Bucket=bucket,Key="fixtures/rectangle.json",Body=json.dumps(result,sort_keys=True).encode(),ContentType="application/json")
    return result
