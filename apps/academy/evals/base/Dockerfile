# A Powerhouse project as `ph init` leaves it, for the eval tasks to build on.
# run.ts builds this image; the tasks' Dockerfiles start FROM it.
FROM node:24-slim

RUN apt-get update -qq \
    && apt-get install -y -qq --no-install-recommends git curl ca-certificates python3 make g++ >/dev/null \
    && rm -rf /var/lib/apt/lists/*

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME/bin:$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@11.0.8 --activate

# Packed mode points every install at the registry that serve-registry.ts runs
# on the host. The file stays in the image, so the agent installs from it too.
ARG REGISTRY_URL=""
RUN if [ -n "$REGISTRY_URL" ]; then echo "registry=${REGISTRY_URL}/" > /root/.npmrc; fi

# A dist-tag (dev, staging, latest, rc, next) or an exact version.
ARG PH_VERSION=dev
# Changes when the packed workspace changes, so a republish rebuilds the layers below.
ARG CACHEBUST=0
RUN echo "cachebust=${CACHEBUST}" >/dev/null && pnpm add -g "ph-cmd@${PH_VERSION}"

RUN git config --global user.name "Eval" && git config --global user.email "eval@example.com" \
    && git config --global init.defaultBranch main

WORKDIR /app
RUN case "$PH_VERSION" in \
      latest|staging|dev|rc|next) ph init project --pnpm --tag "$PH_VERSION" ;; \
      *) ph init project --pnpm --version "$PH_VERSION" ;; \
    esac

COPY strip-docs.sh /opt/ph-evals/strip-docs.sh

# The UI harness for graders, outside the project, so the agent's dependencies
# stay as `ph init` left them. Testing Library resolves the project's React
# through the links. base/test.sh makes it visible to the hidden tests.
COPY ui-harness/ /opt/ph-evals/ui/
RUN cd /opt/ph-evals/ui \
    && npm ci --legacy-peer-deps --no-audit --no-fund --registry=https://registry.npmjs.org/ \
    && ln -s /app/project/node_modules/react /app/project/node_modules/react-dom node_modules/
WORKDIR /app/project
