FROM ph-evals-reading-list
# Keep the default project drive as an intentional alternative.
RUN sed -i 's|{ slug: "powerhouse", name: "project" }|{ slug: "powerhouse", name: "project" }, { slug: "preview", name: "Vetra Preview" }|' hosts/switchboard/host.js \
    && grep -q 'Vetra Preview' hosts/switchboard/host.js
