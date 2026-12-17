"""Run using python -m unittest discover -s tests -p test_remote_cad_worker_candidate.py."""
import os
import unittest
from unittest.mock import patch

os.environ.setdefault("DATABASE_URL", "postgresql://user:pass@example.invalid/db")
os.environ.setdefault("JWT_SECRET", "test-only-xxxxxxxxxxxxxxxxxxxxxxxxxx")

from app.core.config import Settings
from app.core import storage
from app.workers.remote_preflight import validate_remote_env
from botocore.exceptions import ClientError

def config(**kwargs):
    return Settings(_env_file=None, DATABASE_URL="postgresql://user:pass@example.invalid/db",
                    JWT_SECRET="test-only-xxxxxxxxxxxxxxxxxxxxxxxxxx", **kwargs)

class RemoteTests(unittest.TestCase):
    def test_valid(self):
        validate_remote_env({
            "DATABASE_URL": "postgresql://u:p@db.example.invalid/d?sslmode=verify-full",
            "REDIS_URL": "rediss://u:p@queue.example.invalid/0?ssl_check_hostname=true",
            "STELLCODEX_S3_AWS_DEFAULT_CREDENTIALS": "true",
        })
    def test_unsafe_configs(self):
        valid = {
            "DATABASE_URL": "postgresql://u:p@db.example.invalid/d?sslmode=verify-full",
            "REDIS_URL": "rediss://u:p@queue.example.invalid/0?ssl_check_hostname=true",
            "STELLCODEX_S3_AWS_DEFAULT_CREDENTIALS": "true",
        }
        for key, value in [
            ("DATABASE_URL", "postgresql://u:p@localhost/d"),
            ("REDIS_URL", "redis://u:p@redis/0?ssl_check_hostname=true"),
            ("REDIS_URL", "rediss://redis/0?ssl_check_hostname=true"),
            ("REDIS_URL", "rediss://u:p@redis/0?ssl_check_hostname=false"),
            ("REDIS_URL", "rediss://u:p@redis/0?ssl_check_hostname=true&ssl_cert_reqs=none"),
            ("STELLCODEX_S3_AWS_DEFAULT_CREDENTIALS", "false"),
        ]:
            with self.subTest(key=key, value=value):
                with self.assertRaises(ValueError):
                    validate_remote_env(dict(valid, **{key: value}))

    def test_aws_settings_reject_keys_and_insecure_tls(self):
        base = dict(STELLCODEX_S3_AWS_DEFAULT_CREDENTIALS=True,
                    STELLCODEX_S3_BUCKET="unit-test", STELLCODEX_S3_REGION="eu-north-1")
        for override in [
            {"STELLCODEX_S3_ACCESS_KEY_ID": "invalid"},
            {"STELLCODEX_S3_SECRET_ACCESS_KEY": "invalid"},
            {"STELLCODEX_S3_ENDPOINT_URL": "https://example.invalid"},
            {"STELLCODEX_S3_VERIFY_TLS": False},
        ]:
            with self.subTest(override=override):
                with self.assertRaises(ValueError):
                    config(**base, **override)

    def test_aws_client_uses_provider_chain(self):
        cfg = config(STELLCODEX_S3_AWS_DEFAULT_CREDENTIALS=True,
                     STELLCODEX_S3_BUCKET="unit-test", STELLCODEX_S3_REGION="eu-north-1")
        with patch.object(storage.boto3.session, "Session") as session:
            storage.get_s3_client(cfg)
            args = session.return_value.client.call_args.kwargs
            self.assertNotIn("aws_access_key_id", args)
            self.assertNotIn("aws_secret_access_key", args)
            self.assertIsNone(args["endpoint_url"])
            self.assertTrue(args["use_ssl"])
            self.assertTrue(args["verify"])

    def test_aws_missing_bucket_not_created(self):
        cfg = config(STELLCODEX_S3_AWS_DEFAULT_CREDENTIALS=True,
                     STELLCODEX_S3_BUCKET="unit-test", STELLCODEX_S3_REGION="eu-north-1")
        with patch.object(storage, "_build_s3_client") as build:
            client = build.return_value
            client.head_bucket.side_effect = ClientError({"Error": {"Code": "404"}}, "HeadBucket")
            self.assertFalse(storage.ensure_bucket_exists(cfg))
            client.create_bucket.assert_not_called()

    def test_legacy_explicit_minio_unchanged(self):
        cfg = config(STELLCODEX_S3_ENDPOINT_URL="http://minio:9000",
                     STELLCODEX_S3_ACCESS_KEY_ID="test", STELLCODEX_S3_SECRET_ACCESS_KEY="test",
                     STELLCODEX_S3_BUCKET="unit-test")
        self.assertTrue(cfg.s3_enabled)
        with patch.object(storage.boto3.session, "Session") as session:
            storage.get_s3_client(cfg)
            args = session.return_value.client.call_args.kwargs
            self.assertEqual(args["endpoint_url"], "http://minio:9000")
            self.assertEqual(args["aws_access_key_id"], "test")
            self.assertFalse(args["use_ssl"])
