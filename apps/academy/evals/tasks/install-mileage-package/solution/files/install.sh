#!/bin/sh
set -eu
node depot/with-registry.mjs node_modules/.bin/ph-cli install --local @fleet/mileage@2.3.1
