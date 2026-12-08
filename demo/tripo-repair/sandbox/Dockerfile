FROM reform-aifix-worker:pilot-20261206
USER root
RUN apt-get update && apt-get install -y --no-install-recommends gcc libc6-dev \
    && rm -rf /var/lib/apt/lists/* \
    && pip install --no-cache-dir scipy==1.18.1 Cython==3.2.4 setuptools==80.9.0 wheel==0.45.1
# PyPI triangle 20250106 has no Linux/aarch64 wheel. Build its official sources.
# drufat/triangle 595b43eb6682992a0b1012b9671bf860c0e6ae56
# drufat/triangle-c 8b9e1046e5cddab1298d3204f10c93665836cf99
COPY triangle /tmp/triangle
RUN pip install --no-cache-dir --no-build-isolation /tmp/triangle && rm -rf /tmp/triangle
USER 10001
WORKDIR /tmp
ENTRYPOINT ["python"]
