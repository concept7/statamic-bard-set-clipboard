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

    const findSetNode = (values) => {
        const serializedValues = JSON.stringify(values);

        for (const element of document.querySelectorAll(".ProseMirror")) {
            const bard = element.editor?.extensionManager.extensions.find(
                (extension) => extension.name === "set",
            )?.options.bard;
            let match = null;

            element.editor?.state.doc.forEach((node) => {
                if (
                    match === null &&
                    node.type.name === "set" &&
                    (node.attrs.values === values ||
                        JSON.stringify(node.attrs.values) === serializedValues)
                ) {
                    match = node;
                }
            });

            if (bard && match) {
                return { bard, node: match };
            }
        }

        return null;
    };

    const rememberCopiedSets = (bard) => (view) => {
        const meta = {};

        view.state.selection.content().content.forEach((node) => {
            if (node.type.name === "set") {
                meta[node.attrs.id] = bard.meta.existing[node.attrs.id];
            }
        });

        if (Object.keys(meta).length > 0) {
            localStorage.setItem(copiedSelectionKey, JSON.stringify({ meta }));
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

        const copiedMeta = {
            ...read(copiedSetKey).meta,
            ...read(copiedSelectionKey).meta,
        };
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

            localStorage.setItem(
                copiedSetKey,
                JSON.stringify({
                    html: set.outerHTML,
                    meta: source ? { [id]: source.bard.meta.existing[id] } : {},
                }),
            );
            Statamic.$toast.success(__("Set copied"));

            navigator.clipboard
                ?.write([
                    new ClipboardItem({
                        "text/html": new Blob([set.outerHTML], {
                            type: "text/html",
                        }),
                    }),
                ])
                .catch(() => {});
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
            condition: (config) => config.sets?.length > 0,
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
