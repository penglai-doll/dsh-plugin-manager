// dsh-plugin-manager — Client half (hand-written web plugin bundle).
//
// The module table format mirrors a tsdown client bundle: a factory registered
// via window.__ModuleLoader__.load; the factory returns the plugin exports
// surface (apply). The only module dependency is react, a platform seed word.
window.__ModuleLoader__.load({
	id: "dsh-plugin-manager",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		const React = require("react");

		function el(type, props, ...children) {
			return React.createElement(type, props, ...children);
		}

		function errText(e) {
			if (e == null) return "unknown error";
			if (typeof e === "object" && e.message != null) return String(e.message);
			return String(e);
		}

		// Same-origin JSON API to this package's host half.
		async function api(path, body) {
			const res = await fetch("/plugin-manager" + path, body === undefined
				? { method: "GET" }
				: { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
			const text = await res.text();
			let data = null;
			try { data = text ? JSON.parse(text) : null; } catch { data = null; }
			if (!res.ok) {
				throw new Error((data && data.error) || "HTTP " + res.status);
			}
			return data;
		}

		// ---- inline style constants (theme CSS variables where sensible) ------

		const S = {
			root: { display: "flex", flexDirection: "column", gap: 14 },
			head: { display: "flex", alignItems: "center", gap: 8 },
			title: { fontSize: 14, fontWeight: 600, marginRight: "auto" },
			meta: { fontSize: 12, color: "var(--color-text-secondary, #888)" },
			card: { border: "1px solid var(--color-border, #e5e5e5)", borderRadius: 8, padding: 12, display: "flex", flexDirection: "column", gap: 8 },
			cardTitle: { fontSize: 13, fontWeight: 600 },
			row: { display: "flex", flexWrap: "wrap", gap: 8, alignItems: "flex-end" },
			label: { display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: "var(--color-text-secondary, #888)" },
			input: { padding: "6px 8px", border: "1px solid var(--color-border, #ccc)", borderRadius: 6, fontSize: 13, background: "var(--color-bg, transparent)", color: "var(--color-text, inherit)" },
			btn: { padding: "5px 10px", border: "1px solid var(--color-border, #ccc)", borderRadius: 6, background: "transparent", fontSize: 12, cursor: "pointer", color: "var(--color-text, inherit)" },
			btnPrimary: { padding: "5px 10px", border: "1px solid #2563eb", borderRadius: 6, background: "#2563eb", fontSize: 12, cursor: "pointer", color: "#fff" },
			btnDanger: { padding: "5px 10px", border: "1px solid #dc2626", borderRadius: 6, background: "transparent", fontSize: 12, cursor: "pointer", color: "#dc2626" },
			btnEnable: { padding: "5px 10px", border: "1px solid #16a34a", borderRadius: 6, background: "transparent", fontSize: 12, cursor: "pointer", color: "#16a34a" },
			item: { border: "1px solid var(--color-border, #e5e5e5)", borderRadius: 8, padding: 10, display: "flex", flexDirection: "column", gap: 6 },
			itemHead: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" },
			idText: { fontWeight: 600, fontSize: 13 },
			itemActions: { marginLeft: "auto", display: "flex", gap: 6 },
			badge: { fontSize: 11, padding: "2px 6px", borderRadius: 10, border: "1px solid #ccc" },
			badgeSystem: { color: "#6b7280" },
			badgeUser: { color: "#2563eb" },
			badgeBroken: { color: "#dc2626", borderColor: "#dc2626" },
			path: { fontSize: 11, color: "var(--color-text-secondary, #888)", wordBreak: "break-all", fontFamily: "monospace" },
			textArea: { width: "100%", minHeight: 180, fontFamily: "monospace", fontSize: 12, padding: 8, border: "1px solid var(--color-border, #ccc)", borderRadius: 6, boxSizing: "border-box", background: "var(--color-bg-subtle, rgba(0,0,0,.03))", color: "var(--color-text, inherit)" },
			error: { color: "#dc2626", fontSize: 12 },
			note: { fontSize: 12, color: "var(--color-text-secondary, #888)" },
			rowsBox: { display: "flex", flexDirection: "column", gap: 4, padding: 8, background: "var(--color-bg-subtle, rgba(0,0,0,.03))", borderRadius: 6 },
			rowItem: { display: "flex", alignItems: "center", gap: 8, fontSize: 12, padding: "2px 0" },
			rowStatus: { fontSize: 10 },
			rowOn: { color: "#16a34a" },
			rowOff: { color: "#9ca3af" },
			rowId: { fontWeight: 600 },
			rowName: { color: "var(--color-text-secondary, #888)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "42%" },
			rowActions: { marginLeft: "auto", display: "flex", gap: 6 },
			disabledBtn: { opacity: 0.45, cursor: "not-allowed" },
		};

		function ManagerView() {
			const [presets, setPresets] = React.useState(null);
			const [meta, setMeta] = React.useState({ defaultId: "", authorable: false });
			const [dynamics, setDynamics] = React.useState(null);
			const [error, setError] = React.useState(null);
			const [busy, setBusy] = React.useState(false);
			const [expanded, setExpanded] = React.useState(null);
			const [text, setText] = React.useState("");
			const [validations, setValidations] = React.useState({});
			const [confirmDel, setConfirmDel] = React.useState(null);
			const [rowsView, setRowsView] = React.useState(null);
			const [rowsData, setRowsData] = React.useState({});
			const [busyRow, setBusyRow] = React.useState(null);
			const [stopBusy, setStopBusy] = React.useState(null);
			const [form, setForm] = React.useState({ from: "", id: "", name: "" });
			const [formMsg, setFormMsg] = React.useState(null);

			async function refresh() {
				setBusy(true);
				setError(null);
				try {
					const [p, m, d] = await Promise.all([
						api("/list"),
						api("/meta"),
						api("/dynamic"),
					]);
					setPresets(p);
					setMeta(m);
					setDynamics(d);
					setForm((f) => (f.from ? f : { ...f, from: (p && p[0] && p[0].id) || "" }));
				} catch (e) {
					setError(errText(e));
				} finally {
					setBusy(false);
				}
			}

			React.useEffect(() => { refresh(); }, []);

			async function doRead(id) {
				if (expanded === id) { setExpanded(null); return; }
				setExpanded(id);
				try {
					const r = await api("/read?id=" + encodeURIComponent(id));
					setText(r.text);
				} catch (e) {
					setText("读取失败: " + errText(e));
				}
			}

			async function doValidate(id) {
				setValidations((v) => ({ ...v, [id]: "校验中…" }));
				try {
					const r = await api("/validate?id=" + encodeURIComponent(id));
					setValidations((v) => ({ ...v, [id]: r.ok ? "✓ 可挂载" : "✗ " + r.error }));
				} catch (e) {
					setValidations((v) => ({ ...v, [id]: "✗ " + errText(e) }));
				}
			}

			function doCopyFrom(id) {
				setForm((f) => ({ ...f, from: id, id: "", name: "" }));
				setFormMsg(null);
			}

			async function doRemove(id) {
				if (confirmDel !== id) { setConfirmDel(id); return; }
				setConfirmDel(null);
				try {
					await api("/remove", { id });
					setValidations((v) => { const n = { ...v }; delete n[id]; return n; });
					await refresh();
				} catch (e) {
					setError(errText(e));
				}
			}

			async function doCreate() {
				setFormMsg(null);
				if (!form.from || !form.id) { setFormMsg("请填写来源与新 id"); return; }
				try {
					await api("/copy", { from: form.from, id: form.id, name: form.name || null });
					setForm((f) => ({ ...f, id: "", name: "" }));
					await refresh();
				} catch (e) {
					setFormMsg(errText(e));
				}
			}

			async function doShowRows(id) {
				if (rowsView === id) { setRowsView(null); return; }
				setRowsView(id);
				setRowsData((d) => ({ ...d, [id]: { rows: [], loading: true, error: null } }));
				try {
					const r = await api("/rows?id=" + encodeURIComponent(id));
					setRowsData((d) => ({ ...d, [id]: r.ok ? { rows: r.rows, loading: false, error: null } : { rows: [], loading: false, error: r.error } }));
				} catch (e) {
					setRowsData((d) => ({ ...d, [id]: { rows: [], loading: false, error: errText(e) } }));
				}
			}

			async function doToggleRow(presetId, rowId, enabled) {
				const key = presetId + ":" + rowId;
				setBusyRow(key);
				try {
					const r = await api("/set-row-enabled", { id: presetId, rowId, enabled });
					if (!r.ok) {
						setRowsData((d) => ({ ...d, [presetId]: { ...(d[presetId] || { rows: [] }), error: r.error } }));
					} else {
						setRowsData((d) => ({ ...d, [presetId]: { rows: r.rows, loading: false, error: null } }));
						await refresh();
					}
				} catch (e) {
					setRowsData((d) => ({ ...d, [presetId]: { ...(d[presetId] || { rows: [] }), error: errText(e) } }));
				} finally {
					setBusyRow(null);
				}
			}

			async function doStopDynamic(pluginId) {
				setStopBusy(pluginId);
				try {
					await api("/dynamic/stop", { pluginId });
					await refresh();
				} catch (e) {
					setError(errText(e));
				} finally {
					setStopBusy(null);
				}
			}

			if (busy && presets === null) {
				return el("div", { style: S.root }, el("div", null, "加载中…"));
			}

			return el("div", { style: S.root },
				el("div", { style: S.head },
					el("span", { style: S.title }, "插件管理"),
					el("span", { style: S.meta }, "默认 preset：" + (meta.defaultId || "—")),
					el("button", { style: S.btn, onClick: refresh, disabled: busy }, busy ? "刷新中…" : "刷新"),
				),
				error ? el("div", { style: S.error }, error) : null,

				el("div", { style: S.card },
					el("div", { style: S.cardTitle }, "新建 preset（复制既有 preset）"),
					el("div", { style: S.row },
						el("label", { style: S.label }, "来源 ",
							el("select", {
								style: S.input,
								value: form.from,
								onChange: (e) => setForm((f) => ({ ...f, from: e.target.value })),
							}, (presets || []).map((p) => el("option", { key: p.id, value: p.id }, p.id))),
						),
						el("label", { style: S.label }, "新 id ",
							el("input", {
								style: S.input,
								value: form.id,
								placeholder: "my-preset",
								onChange: (e) => setForm((f) => ({ ...f, id: e.target.value })),
							}),
						),
						el("label", { style: S.label }, "显示名 ",
							el("input", {
								style: S.input,
								value: form.name,
								placeholder: "可选",
								onChange: (e) => setForm((f) => ({ ...f, name: e.target.value })),
							}),
						),
						el("button", { style: { ...S.btnPrimary, ...(!meta.authorable ? S.disabledBtn : {}) }, onClick: doCreate, disabled: !meta.authorable }, "复制新建"),
					),
					formMsg ? el("div", { style: S.error }, formMsg) : null,
					meta.authorable ? null : el("div", { style: S.note }, "当前部署没有可写 preset 根目录，无法创作。"),
				),

				el("div", { style: S.card },
					el("div", { style: S.cardTitle }, "Preset 列表"),
					(presets || []).map((p) => {
						const isExpanded = expanded === p.id;
						const isRows = rowsView === p.id;
						const rd = rowsData[p.id];
						return el("div", { key: p.id, style: S.item },
							el("div", { style: S.itemHead },
								el("span", { style: S.idText }, p.id),
								el("span", { style: { ...S.badge, ...(p.trust === "system" ? S.badgeSystem : S.badgeUser) } }, p.trust),
								p.broken ? el("span", { style: { ...S.badge, ...S.badgeBroken } }, "损坏") : null,
								p.rows ? el("span", { style: S.meta }, "行 " + p.rows.total + " · 禁用 " + p.rows.disabled) : null,
								el("span", { style: S.itemActions },
									el("button", { style: S.btn, onClick: () => doRead(p.id) }, isExpanded ? "收起" : "查看"),
									el("button", { style: S.btn, onClick: () => doShowRows(p.id) }, isRows ? "收起列表" : "启用状态（列表）"),
									el("button", { style: S.btn, onClick: () => doValidate(p.id) }, "校验"),
									el("button", { style: S.btn, onClick: () => doCopyFrom(p.id) }, "复制"),
									p.trust === "user"
										? el("button", { style: S.btnDanger, onClick: () => doRemove(p.id) }, confirmDel === p.id ? "确认删除？" : "删除")
										: null,
								),
							),
							el("div", { style: S.path }, p.path),
							validations[p.id] ? el("div", { style: S.meta }, validations[p.id]) : null,
							isRows
								? el("div", { style: S.rowsBox },
										rd === undefined || rd.loading
											? el("div", null, "解析中…")
											: rd.error
												? el("div", { style: S.error }, rd.error)
												: el("div", null,
														(rd.rows || []).map((r) => {
															const isOff = r.disabled || r.dynamicDisabled;
															const key = p.id + ":" + r.rowId;
															const toggling = busyRow === key;
															return el("div", { key: r.rowId, style: S.rowItem },
																el("span", { style: { ...S.rowStatus, ...(isOff ? S.rowOff : S.rowOn) } }, "●"),
																el("span", { style: S.rowId }, r.rowId),
																r.dynamicDisabled ? el("span", { style: { ...S.badge, ...S.badgeBroken } }, "动态") : null,
																el("span", { style: S.rowName }, r.name),
																el("span", { style: S.rowActions },
																	el("button", {
																		style: { ...(isOff ? S.btnEnable : S.btnDanger), ...(p.trust !== "user" || toggling ? S.disabledBtn : {}) },
																		disabled: p.trust !== "user" || toggling,
																		onClick: () => doToggleRow(p.id, r.rowId, isOff),
																	}, toggling ? "…" : (isOff ? "启用" : "禁用")),
																),
															);
														}),
														p.trust === "user"
															? el("div", { style: S.note }, "改动写入 agent.cordis.yml，对之后新建的会话生效；正在运行的会话不受影响。")
															: el("div", { style: S.note }, "随附 preset 只读：先用「复制」得到 user 副本，再改副本的行。"),
													),
											)
								: null,
							isExpanded ? el("textarea", { style: S.textArea, readOnly: true, value: text }) : null,
						);
					}),
				),

				el("div", { style: S.card },
					el("div", { style: S.cardTitle }, "动态插件（进程内存态，重启即失）"),
					dynamics === null
						? el("div", { style: S.meta }, "加载中…")
						: (dynamics.length === 0
							? el("div", { style: S.note }, "当前没有动态 Cordis 插件。")
							: dynamics.map((d) => {
									const pkg = (d.packages || []).slice(-1)[0];
									return el("div", { key: d.pluginId, style: S.item },
										el("div", { style: S.itemHead },
											el("span", { style: S.idText }, d.pluginId),
											el("span", { style: d.running ? { ...S.badge, color: "#16a34a", borderColor: "#16a34a" } : S.badge }, d.running ? "运行中" : "已停止"),
											pkg ? el("span", { style: S.meta }, pkg.name || "") : null,
											el("span", { style: S.itemActions },
												el("button", {
													style: { ...S.btnDanger, ...(!d.running || stopBusy === d.pluginId ? S.disabledBtn : {}) },
													disabled: !d.running || stopBusy === d.pluginId,
													onClick: () => doStopDynamic(d.pluginId),
												}, stopBusy === d.pluginId ? "停止中…" : "停止"),
											),
										),
										el("div", { style: S.path }, "版本 " + (d.packages || []).length + " 个 · 当前 " + (d.currentPackageId || "—") + " · 属主会话 " + d.agentId),
									);
								})),
				),
			);
		}

		function apply(ctx) {
			const slots = ctx.get("slots");
			if (slots === undefined) return;
			slots.inject("settings.plugins.tab", () => slots.register(
				{ name: "settings.plugins.tab", id: "manager", order: 100, label: "插件管理" },
				() => el(ManagerView),
			));
		}

		exports.apply = apply;
		return module.exports;
	}
});
