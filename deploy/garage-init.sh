#!/bin/sh
# Makes what the app needs in Garage: the layout of the single node, the bucket and the key.
# Every step checks first, so the script is safe to run again. It runs in the garage-init service
# (deploy/compose.yaml), with prod.env as its environment.
set -eu

bucket=${S3_BUCKET:-airepetitor-files}
: "${S3_ACCESS_KEY_ID:?set S3_ACCESS_KEY_ID in prod.env: GK and 24 hex digits}"
: "${S3_SECRET_ACCESS_KEY:?set S3_SECRET_ACCESS_KEY in prod.env: 64 hex digits}"

# A node without a role is a new node. The id is the first column of the status.
node=$(garage status | awk '/NO ROLE ASSIGNED/ { print $1; exit }')
if [ -n "$node" ]; then
  echo "garage-init: making the layout"
  # The capacity is only a hint for one node.
  garage layout assign -z dc1 -c 1G "$node"
  garage layout apply --version 1
fi

if ! garage bucket info "$bucket" >/dev/null 2>&1; then
  echo "garage-init: making the bucket $bucket"
  garage bucket create "$bucket"
fi

if ! garage key info "$S3_ACCESS_KEY_ID" >/dev/null 2>&1; then
  echo "garage-init: importing the key"
  garage key import --yes -n airepetitor "$S3_ACCESS_KEY_ID" "$S3_SECRET_ACCESS_KEY"
fi

# Allowing again changes nothing.
garage bucket allow --read --write "$bucket" --key "$S3_ACCESS_KEY_ID"
echo "garage-init: done"
