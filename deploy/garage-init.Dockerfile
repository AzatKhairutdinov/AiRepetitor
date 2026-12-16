# The one-time step of Garage (deploy/garage-init.sh). The Garage image has no shell, so this image
# adds the garage program to a small image that has one. Compose builds it on the first start.
ARG GARAGE_IMAGE
FROM ${GARAGE_IMAGE} AS garage

FROM alpine:3.22
COPY --from=garage /garage /usr/local/bin/garage
