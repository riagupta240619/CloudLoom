# Connecting a real AWS account — read-only collection

**Nothing in CloudLoom automatically creates an IAM user, CloudTrail trail, EC2 instance, S3 bucket, or AWS billing resource.** AWS configuration must be performed in an account that you own or are explicitly authorized to administer, with budget approval.

## 1. AWS CloudTrail delivery

1. In AWS Console select the authorized account and region.
2. In **CloudTrail → Trails**, use an existing trail or, with supervisor approval, configure a multi-region trail that delivers **management events** to a private S3 bucket. Leave data events and optional paid features off unless needed and budgeted. AWS CloudTrail trails and S3 storage/request usage may have costs.
3. Verify in S3 that ordinary CloudTrail JSON gzip objects exist, commonly in `AWSLogs/<account-id>/CloudTrail/<region>/<year>/<month>/<day>/...`. The collector reads a configurable prefix, and supports `.json.gz`, `.json`, `.jsonl`, `.ndjson` under that prefix.
4. CloudTrail may deliver several minutes after activity; CloudLoom will not cause security-test activity. Use ordinary authorized activity to validate audit logging.

**Never paste real access keys into a GitHub repository or share them in chat.** Prefer short-lived AWS IAM Identity Center SSO profiles for local development or an EC2 instance role for server deployment.

## 2. Least-privilege IAM role/policy

Ask the AWS account administrator to attach an S3 **read-only** policy like this to the approved role (replace the bracketed example values with actual IDs and the precise prefix). The separate `s3:ListBucket` bucket permission and `s3:GetObject` object permission are both required:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "ListOnlyApprovedCloudTrailPrefix",
      "Effect": "Allow",
      "Action": ["s3:ListBucket"],
      "Resource": "arn:aws:s3:::<audit-bucket>",
      "Condition": {
        "StringLike": {
          "s3:prefix": [
            "AWSLogs/<account-id>/CloudTrail/*"
          ]
        }
      }
    },
    {
      "Sid": "ReadOnlyApprovedCloudTrailObjects",
      "Effect": "Allow",
      "Action": ["s3:GetObject"],
      "Resource": "arn:aws:s3:::<audit-bucket>/AWSLogs/<account-id>/CloudTrail/*"
    }
  ]
}
```

If source objects use customer-managed KMS keys (SSE-KMS), the role also needs narrowly scoped `kms:Decrypt` permissions on the approved key. No `cloudtrail:StopLogging`, `s3:DeleteObject`, `iam:*` or other write access is required for collection.

For local development, this is an **example** of the expected `.env` settings:

```dotenv
ENABLE_REAL_AWS=true
AWS_REGION=ap-south-1
AWS_PROFILE=cloudloom-readonly
AWS_CLOUDTRAIL_BUCKET=<audit-bucket>
AWS_CLOUDTRAIL_PREFIX=AWSLogs/<account-id>/CloudTrail
```

Use your normal AWS SSO/profile login on the host, then:

```powershell
aws sso login --profile cloudloom-readonly
$env:AWS_CONFIG_DIR = "$HOME\.aws"
docker compose -f compose.yaml -f compose.aws.yaml up --build -d
```

The AWS config directory is mounted read-only into the CloudLoom container. The container obtains the identity through boto3's standard credential provider chain. The dashboard itself does not prompt for AWS secrets.

## 3. Optional encrypted S3 export

The default is a **local download** from `/api/datasets/{id}/download` and a JSON manifest. For the approved receiving XDR team, optionally use a **different private export prefix or bucket** and narrowly scoped `s3:PutObject` permission. If using a different bucket, scope `s3:PutObject` to `arn:aws:s3:::<export-bucket>/exports/cloudloom/*`; add `s3:GetObject` so the generated signed GET URLs function, and `kms:Encrypt` if using SSE-KMS. Confirm bucket public access block and bucket policy before use.

```dotenv
ALLOW_S3_PUBLISH=true
AWS_EXPORT_BUCKET=<private-export-bucket>
AWS_EXPORT_PREFIX=exports/cloudloom
```

Then call `POST /api/datasets/{id}/publish`. The API issues JSONL and manifest keys and presigned download links expiring after 15 minutes. URLs grant temporary read access and must not be stored in public logs.

## 4. Acceptance test (requires your account)

1. Verify `aws sts get-caller-identity --profile cloudloom-readonly` returns the intended account.
2. Confirm the approved trail delivered a benign event into the configured S3 prefix.
3. Select **Real only** in the CloudLoom dashboard and click **Start manual ingestion**.
4. Verify event `metadata.origin=real_aws` and `metadata.synthetic=false`.
5. Select **Both** and confirm synthetic and real records retain distinct source names and cannot cross-correlate.
6. Download JSONL and manifest; independently compute SHA-256 and compare the manifest checksum.
7. Check repeat collection skips duplicates; inspect errors for inaccessible/corrupted objects.
8. Validate a reference JSONL sample in the receiving Wazuh instance (see WAZUH.md).
9. Confirm budget alerts/clean-up plan with the account owner.

If credentials are unavailable or the bucket has no logs, real AWS acceptance **cannot be considered passed**. An AWS S3 read-only role does not allow arbitrary real-world attack simulation, and the integration never executes attacks.

## Server deployment

This repo's Compose file targets **localhost development only**, not production. Before using a cloud VM, protect the UI/API with authentication + HTTPS (reverse proxy), configure access logs and retention, restrict all network security groups, protect secrets, isolate storage and OpenSearch, adopt an AWS instance role, and review costs. Do not expose port 8080 publicly in the provided configuration.
