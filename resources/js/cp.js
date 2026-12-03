Statamic.booting(() => {
    const copiedSetKey = "statamic-bard-set-clipboard";
    const copiedSelectionKey = "statamic-bard-set-clipboard.selection";
    const restoredSlices = new WeakSet();

    const read = (key) => {
        try {
            return JSON.parse(localStorage.getItem(key)) ?? {};
        } catch {
            return {};
        }
    };

    const write = (key, value) => {
        try {
            localStorage.removeItem(key);
            localStorage.setItem(
                key,
                JSON.stringify({ ...value, copiedAt: Date.now() }),
            );
            return true;
        } catch {
            return false;
        }
    };

    const findSetNode = (values) => {
        const rawValues = window.Vue?.toRaw(values) ?? values;
        const serializedValues = JSON.stringify(values);
        const sets = [];

        document.querySelectorAll(".ProseMirror").forEach((element) => {
            const bard = element.editor?.extensionManager.extensions.find(
                (extension) => extension.name === "set",
            )?.options.bard;

            element.editor?.state.doc.forEach((node) => {
                if (bard && node.type.name === "set") {
                    sets.push({ bard, node });
                }
            });
        });

        return (
            sets.find(({ node }) => node.attrs.values === rawValues) ??
            sets.find(
                ({ node }) =>
                    JSON.stringify(node.attrs.values) === serializedValues,
            ) ??
            null
        );
    };

    const rememberCopiedSets = (bard) => (view) => {
        const meta = {};

        view.state.selection.content().content.forEach((node) => {
            if (node.type.name === "set") {
                meta[node.attrs.id] = bard.meta.existing[node.attrs.id];
            }
        });

        if (Object.keys(meta).length > 0) {
            write(copiedSelectionKey, { meta });
        }

        return false;
    };

    const restoreCopiedMeta = (bard) => (view, event, slice) => {
        const sets = [];
        slice.content.forEach((node) => {
            if (node.type.name === "set") {
                sets.push(node.attrs);
            }
        });

        if (sets.length === 0 || restoredSlices.has(slice)) {
            return false;
        }

        const handles = bard.setConfigs.map((setConfig) => setConfig.handle);

        if (sets.some((set) => !handles.includes(set.values?.type))) {
            Statamic.$toast.error(
                __("This set is not available in this field"),
            );
            return true;
        }

        const copiedMeta = Object.assign(
            {},
            ...[read(copiedSetKey), read(copiedSelectionKey)]
                .sort(
                    (first, second) =>
                        (first.copiedAt ?? 0) - (second.copiedAt ?? 0),
                )
                .map((copied) => copied.meta),
        );
        const missingMeta = Object.fromEntries(
            sets
                .filter(
                    (set) => copiedMeta[set.id] && !bard.meta.existing[set.id],
                )
                .map((set) => [set.id, copiedMeta[set.id]]),
        );

        if (Object.keys(missingMeta).length === 0) {
            return false;
        }

        bard.updateMeta({
            ...bard.meta,
            existing: { ...bard.meta.existing, ...missingMeta },
        });
        restoredSlices.add(slice);
        bard.$nextTick(() =>
            view.someProp("handlePaste", (handler) =>
                handler(view, event, slice),
            ),
        );

        return true;
    };

    Statamic.$fieldActions.add("bard-fieldtype-set", {
        title: __("Copy Set"),
        visibleWhenReadOnly: true,
        run: ({ values }) => {
            const source = findSetNode(values);
            const id = source?.node.attrs.id ?? null;
            const set = document.createElement("bard-set");
            set.setAttribute("data-pm-slice", "0 0 []");
            set.textContent = JSON.stringify({
                id,
                enabled: source?.node.attrs.enabled ?? true,
                values,
            });

            const stored = write(copiedSetKey, {
                html: set.outerHTML,
                meta: source ? { [id]: source.bard.meta.existing[id] } : {},
            });
            const copiedToClipboard =
                typeof ClipboardItem === "function" && navigator.clipboard
                    ? navigator.clipboard
                          .write([
                              new ClipboardItem({
                                  "text/html": new Blob([set.outerHTML], {
                                      type: "text/html",
                                  }),
                              }),
                          ])
                          .then(
                              () => true,
                              () => false,
                          )
                    : Promise.resolve(false);

            copiedToClipboard.then((copied) => {
                if (copied) {
                    Statamic.$toast.success(__("Set copied"));
                } else if (stored) {
                    Statamic.$toast.info(
                        __(
                            "Set copied, but only the Paste Set button can paste it",
                        ),
                    );
                } else {
                    Statamic.$toast.error(__("The set could not be copied"));
                }
            });
        },
    });

    Statamic.$bard.addExtension(({ bard, tiptap }) =>
        tiptap.core.Extension.create({
            name: "setClipboard",
            priority: 1000,
            addProseMirrorPlugins: () => [
                new tiptap.pm.state.Plugin({
                    props: {
                        handleDOMEvents: {
                            copy: rememberCopiedSets(bard),
                            cut: rememberCopiedSets(bard),
                        },
                        handlePaste: restoreCopiedMeta(bard),
                    },
                }),
            ],
        }),
    );

    Statamic.$bard.buttons((buttons) => {
        buttons.push({
            name: "pasteset",
            text: __("Paste Set"),
            svg: "clipboard",
            condition: (config) =>
                config.sets?.some((group) => group.sets?.length > 0) ?? false,
            command: (editor) => {
                const { html } = read(copiedSetKey);

                if (!html) {
                    Statamic.$toast.error(__("Copy a set first"));
                    return;
                }

                editor.view.pasteHTML(html);
            },
        });
    });
});
