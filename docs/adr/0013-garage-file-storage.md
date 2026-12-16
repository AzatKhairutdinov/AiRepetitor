# Production keeps the files in Garage, an S3-compatible server in Docker Compose

Production on the owner's Mac ([ADR 0009](0009-production-on-the-owners-mac.md)) kept the files of Materials in the R2 emulation of `wrangler dev --local`, in the folder `v3/r2` of the app volume. A big video was one request, and a break in the network started it again. Now a separate file server, Garage, runs in `deploy/compose.yaml` and speaks the S3 protocol. The API signs links for it with the same code that signs links for Cloudflare R2 or AWS S3, so a later move to either one is a change of settings in `prod.env`, not of code.

**Why Garage:** it is one small program with one config file, made for a single machine and for few resources. It has multipart upload, which upload in parts needs. Its image is public, and its data and metadata sit in one volume, so the backup service copies it like the other volumes.

**Options we rejected:**

- **MinIO.** It is the best-known S3 server. Its community edition is now in maintenance mode and the vendor no longer publishes ready images for it. We have not verified this, because we could not reach the network when we chose. A server whose images we cannot pin is a poor base for a store of files.
- **SeaweedFS.** It does more than we need: master, volume servers and a filer, each a process to run. That is too heavy for one Mac.
- **Keep the R2 emulation.** It cannot list the parts of an upload, so an upload cannot continue after a break. It also ties files to the Wrangler data format.

**Two addresses:** the API and the worker reach Garage inside Docker, at `http://garage:3900` (`S3_ENDPOINT`). The browser reaches it at `https://repetitor.local/s3` (`S3_PUBLIC_ENDPOINT`). A link is signed for the address that opens it, because the signature covers the host and the path. A link for the worker uses the first address, and a link for the browser uses the second.

**Why the same address with the path `/s3`:** the browser then talks to one origin, so there is no CORS, no mixed content and no second certificate. Caddy takes `/s3/*`, removes the prefix and passes the request to Garage with the same `Host` header. The API signs the path without the prefix and adds the prefix to the link afterwards, so the signature Garage checks is the one the API made. Garage has no published port, so only Caddy reaches it, and a request without a valid signature gets 403.

**Setup:** the service `garage-init` runs once after Garage is healthy. It makes the layout of the single node, the bucket and the key from `prod.env`. The owner makes the key id (`GK` and 24 hex digits), the secret and the RPC secret of Garage, and Garage does not make them. Garage keeps its metadata in SQLite, which survives a power loss better than LMDB and opens on another processor type.

**Backup:** the backup service mounts the volume `airepetitor-s3` and Garage carries the label that stops it during the copy, so the copy is consistent. The README restores it.

**Consequences:**

- Garage has one node and one copy of each file. The nightly copy is the only other one.
- The updater does not follow Garage. A new version is a change of `deploy/compose.yaml`; read its release notes first, because a major version can change the data format.
- Garage reads `prod.env` as the other services do, so it sees the other secrets in its environment. It uses only `GARAGE_RPC_SECRET`.
- The existing files stay in `v3/r2` until a one-time step moves them. The app uses Garage only when `S3_ENDPOINT` and the key are set.

**What would change the choice:** a vendor image of MinIO that we can pin; a second machine, which asks for a layout with more than one node and a higher replication factor; a store of files too big for the Mac's disk, which asks for Cloudflare R2 or AWS S3; or a Garage release that drops the single-node mode.
