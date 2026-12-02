# 0257. Linux images use upstream native binaries

- Status: Accepted
- Date: 2026-12-03

## Context

[Record 0241](0241-linux-images-build-fixed-native-libraries.md) builds
Sharp and libvips from source to fix three libraries in the image. Sharp
0.35.6 and its official libvips bundle 1.3.5 include the fixes. The bundle
uses libheif 1.23.7, libpng 1.6.59, and Expat 2.11.0.

## Decision

Install the upstream Sharp and libvips packages for Linux glibc amd64 and
arm64. Pin the package integrity in the frozen lockfile. Fetch the dependencies
before the application files enter the build. Install offline and disable
dependency scripts during install and deploy. The deploy prefers the local
package store and can request registry metadata to verify its production
lockfile. Remove the native compilation and its dedicated cache steps.

Keep the exact native sources, license texts, upstream build recipes and
patches in the image. The Sharp npm archive includes the C++ source, native
build configuration and install script. The libvips bundle has its upstream
recipe and the source archives of its embedded components. The
corresponding librsvg crate archives use the checksums from its release
lockfile. `/app/licenses/SOURCE.txt` tells operators how to replace the shared
libvips library with an ABI-compatible build. This also permits changes to the
components that the upstream build links into libvips.

Both native image checks verify which Sharp add-on and libvips library load.
They check their hashes, the upstream component versions, the loader limits,
and use of a replacement library. The image smoke test and release publication
use the same build and proof path.

## Consequences

An amd64 host must supply SSE4.2. The Debian glibc base, image command,
storage format, and supported input formats stay the same. Future fixes to
the native libraries require a reviewed prebuilt bundle. The image proof
checks the embedded components against the version record for the exact
upstream binary. It no longer calls individual version functions for the
libraries linked into the bundle.

The app image no longer needs a C or Rust toolchain. The corresponding source
stays in the published image, including source for embedded components. The
Docker build does not use those archives to compile the app's native binaries.
