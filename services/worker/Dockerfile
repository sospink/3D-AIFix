FROM python:3.12-slim@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016 AS pmp
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates cmake g++ make curl && rm -rf /var/lib/apt/lists/*
COPY services/worker/native/pmp /build/pmp
RUN cmake -S /build/pmp -B /build/output -DCMAKE_BUILD_TYPE=Release -DCMAKE_INSTALL_PREFIX=/opt/pmp && cmake --build /build/output --parallel 2 && cmake --install /build/output
COPY scripts/build-meshoptimizer.sh /build/scripts/build-meshoptimizer.sh
RUN WORKER_PYTHON=/opt/pmp/bin/python sh /build/scripts/build-meshoptimizer.sh

FROM python:3.12-slim@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016
WORKDIR /app
COPY services/worker/requirements.lock.txt ./requirements.lock.txt
RUN pip install --no-cache-dir --require-hashes -r requirements.lock.txt
COPY services/worker/pyproject.toml ./pyproject.toml
COPY services/worker/src ./src
COPY --from=pmp /opt/pmp/ /usr/local/
RUN pip install --no-cache-dir --no-deps . && useradd --system --uid 10001 worker
USER 10001
CMD ["python", "-m", "aifix_worker"]
