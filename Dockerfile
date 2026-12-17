FROM node:22-bookworm-slim AS frontend
WORKDIR /build
COPY build.mjs ./
COPY frontend/ ./frontend/
RUN node build.mjs

FROM python:3.12-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    MPLBACKEND=Agg \
    PORT=7860

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates git libgomp1 \
    && rm -rf /var/lib/apt/lists/*
COPY backend/requirements.txt /tmp/scope-requirements.txt
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch==2.7.1 \
    && pip install --no-cache-dir -r /tmp/scope-requirements.txt

RUN git init --quiet /opt/scope \
    && git -C /opt/scope fetch --depth=1 https://github.com/98177qdn/SCOPE.git 959de3bf5e2ccaaecdd749a0ae0059ddb27536e1 \
    && git -C /opt/scope checkout --quiet --detach FETCH_HEAD \
    && test -f /opt/scope/tmp/scope/DLinear.pt

RUN useradd --create-home --uid 1000 app
WORKDIR /home/app/site
COPY --from=frontend --chown=app:app /build/dist/ ./dist/
COPY --chown=app:app backend/ ./backend/
USER app
EXPOSE 7860

CMD ["python", "backend/server.py", "--cloud", "--scope-repo", "/opt/scope", "--checkpoint", "/opt/scope/tmp/scope", "--model-label", "作者预训练检查点"]
