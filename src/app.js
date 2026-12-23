(() => {
  const config = window.SPIM_CONFIG || {};
  const configured = /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(config.supabaseUrl || "") &&
    typeof config.supabaseAnonKey === "string" && config.supabaseAnonKey.length > 20;
  const authView = document.querySelector("#authView");
  const accessView = document.querySelector("#accessView");
  const appView = document.querySelector("#appView");
  const toast = document.querySelector("#toast");
  let supabase;
  let materials = [];
  let movements = [];
  let currentUser;
  let deferredInstallPrompt;
  let toastTimer;

  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
  const number = (value) => Number(value || 0).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
  const currency = (value) => Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const dateTime = (value) => new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

  function showToast(message, isError = false) {
    window.clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.toggle("error", isError);
    toast.classList.add("visible");
    toastTimer = window.setTimeout(() => toast.classList.remove("visible"), 3600);
  }

  function showView(view) {
    authView.hidden = view !== "auth";
    accessView.hidden = view !== "access";
    appView.hidden = view !== "app";
    document.querySelector(".mobile-nav").hidden = view !== "app";
  }

  function setBusy(button, busy, label) {
    button.disabled = busy;
    if (busy) {
      button.dataset.originalText = button.textContent;
      button.textContent = label;
    } else if (button.dataset.originalText) {
      button.textContent = button.dataset.originalText;
      delete button.dataset.originalText;
    }
  }

  async function checkMembership(user) {
    const { data, error } = await supabase.from("app_members")
      .select("user_id, active").eq("user_id", user.id).eq("active", true).maybeSingle();
    if (error) throw error;
    return Boolean(data);
  }

  async function onSession(session) {
    if (!session) {
      currentUser = undefined;
      showView("auth");
      return;
    }
    currentUser = session.user;
    try {
      const allowed = await checkMembership(session.user);
      if (!allowed) {
        document.querySelector("#accessMessage").textContent =
          `${session.user.email || "Sua conta"} ainda não está autorizada para este estoque.`;
        showView("access");
        return;
      }
      document.querySelector("#userEmail").textContent = session.user.email || "Usuário";
      document.querySelector("#userInitial").textContent = (session.user.email || "U").slice(0, 1).toUpperCase();
      showView("app");
      await refreshData();
    } catch (error) {
      showView("auth");
      showToast(`Não foi possível verificar seu acesso: ${error.message}`, true);
    }
  }

  async function refreshData() {
    const [materialResult, movementResult] = await Promise.all([
      supabase.from("materials").select("*").order("name"),
      supabase.from("stock_movements").select("id, material_id, movement_type, quantity, note, created_at, actor_email, materials(name, sku)").order("created_at", { ascending: false }).limit(200)
    ]);
    if (materialResult.error) throw materialResult.error;
    if (movementResult.error) throw movementResult.error;
    materials = materialResult.data || [];
    movements = movementResult.data || [];
    render();
  }

  function materialStatus(item) {
    return Number(item.quantity) <= Number(item.min_stock)
      ? '<span class="badge badge-low">Estoque baixo</span>'
      : '<span class="badge">Em estoque</span>';
  }

  function materialRows(items, includeActions = true) {
    if (!items.length) return '<div class="empty-state">Nenhum material cadastrado. Use “Novo material” para começar.</div>';
    return `<table><thead><tr><th>Material</th><th>Categoria</th><th>Quantidade</th><th>Mínimo</th><th>Status</th>${includeActions ? "<th>Ações</th>" : ""}</tr></thead><tbody>${items.map((item) => `
      <tr>
        <td><span class="item-name">${esc(item.name)}</span><span class="sub-cell">${esc(item.sku || "Sem código")}${item.location ? ` · ${esc(item.location)}` : ""}</span></td>
        <td>${esc(item.category || "—")}</td>
        <td>${number(item.quantity)} ${esc(item.unit)}</td>
        <td>${number(item.min_stock)} ${esc(item.unit)}</td>
        <td>${materialStatus(item)}</td>
        ${includeActions ? `<td><div class="row-actions"><button class="table-action" data-move="${esc(item.id)}" type="button">Movimentar</button><button class="table-action" data-edit="${esc(item.id)}" type="button">Editar</button><button class="table-action danger" data-delete="${esc(item.id)}" type="button">Excluir</button></div></td>` : ""}
      </tr>`).join("")}</tbody></table>`;
  }

  function renderMovements() {
    if (!movements.length) return '<div class="empty-state">Nenhuma movimentação registrada.</div>';
    return `<table><thead><tr><th>Data</th><th>Material</th><th>Tipo</th><th>Quantidade</th><th>Usuário</th><th>Observação</th></tr></thead><tbody>${movements.map((item) => `
      <tr><td>${dateTime(item.created_at)}</td><td><span class="item-name">${esc(item.materials?.name || "Material removido")}</span><span class="sub-cell">${esc(item.materials?.sku || "")}</span></td>
      <td><span class="badge ${item.movement_type === "entrada" ? "badge-in" : "badge-out"}">${item.movement_type === "entrada" ? "Entrada" : "Saída"}</span></td>
      <td>${number(item.quantity)}</td><td>${esc(item.actor_email || "—")}</td><td>${esc(item.note || "—")}</td></tr>`).join("")}</tbody></table>`;
  }

  function render() {
    const lowItems = materials.filter((item) => Number(item.quantity) <= Number(item.min_stock));
    document.querySelector("#statMaterials").textContent = number(materials.length);
    document.querySelector("#statUnits").textContent = number(materials.reduce((sum, item) => sum + Number(item.quantity), 0));
    document.querySelector("#statLow").textContent = number(lowItems.length);
    document.querySelector("#statValue").textContent = currency(materials.reduce((sum, item) => sum + Number(item.quantity) * Number(item.unit_cost), 0));
    document.querySelector("#dashboardTable").innerHTML = materialRows(materials.slice(0, 6), false);
    applyMaterialFilters();
    document.querySelector("#movementsTable").innerHTML = renderMovements();
  }

  function applyMaterialFilters() {
    const query = document.querySelector("#searchInput").value.trim().toLocaleLowerCase("pt-BR");
    const onlyLow = document.querySelector("#lowStockFilter").checked;
    const filtered = materials.filter((item) => {
      const matchesQuery = [item.name, item.sku, item.category, item.location].some((value) =>
        String(value || "").toLocaleLowerCase("pt-BR").includes(query));
      return matchesQuery && (!onlyLow || Number(item.quantity) <= Number(item.min_stock));
    });
    document.querySelector("#materialsTable").innerHTML = materialRows(filtered);
  }

  function resetMaterialForm() {
    document.querySelector("#materialForm").reset();
    document.querySelector("#materialId").value = "";
    document.querySelector("#materialUnit").value = "un";
    document.querySelector("#materialQuantity").value = "0";
    document.querySelector("#materialMinimum").value = "0";
    document.querySelector("#materialCost").value = "0";
    document.querySelector("#materialQuantity").disabled = false;
    document.querySelector("#materialEditHint").hidden = true;
    document.querySelector("#materialDialogTitle").textContent = "Novo material";
  }

  function openMaterial(item) {
    resetMaterialForm();
    if (item) {
      document.querySelector("#materialDialogTitle").textContent = "Editar material";
      document.querySelector("#materialId").value = item.id;
      document.querySelector("#materialName").value = item.name;
      document.querySelector("#materialSku").value = item.sku || "";
      document.querySelector("#materialCategory").value = item.category || "";
      document.querySelector("#materialUnit").value = item.unit;
      document.querySelector("#materialLocation").value = item.location || "";
      document.querySelector("#materialQuantity").value = item.quantity;
      document.querySelector("#materialQuantity").disabled = true;
      document.querySelector("#materialMinimum").value = item.min_stock;
      document.querySelector("#materialCost").value = item.unit_cost;
      document.querySelector("#materialEditHint").hidden = false;
    }
    document.querySelector("#materialDialog").showModal();
  }

  async function saveMaterial(event) {
    event.preventDefault();
    const button = document.querySelector("#saveMaterialButton");
    setBusy(button, true, "Salvando...");
    const id = document.querySelector("#materialId").value;
    const payload = {
      name: document.querySelector("#materialName").value.trim(),
      sku: document.querySelector("#materialSku").value.trim() || null,
      category: document.querySelector("#materialCategory").value.trim() || null,
      unit: document.querySelector("#materialUnit").value.trim(),
      location: document.querySelector("#materialLocation").value.trim() || null,
      min_stock: Number(document.querySelector("#materialMinimum").value),
      unit_cost: Number(document.querySelector("#materialCost").value)
    };
    if (!id) payload.quantity = Number(document.querySelector("#materialQuantity").value);
    const result = id
      ? await supabase.from("materials").update(payload).eq("id", id)
      : await supabase.from("materials").insert(payload);
    setBusy(button, false);
    if (result.error) {
      showToast(`Não foi possível salvar: ${result.error.message}`, true);
      return;
    }
    document.querySelector("#materialDialog").close();
    showToast(id ? "Material atualizado." : "Material cadastrado.");
    await refreshData();
  }

  function openMovement(id) {
    const item = materials.find((material) => material.id === id);
    if (!item) return;
    document.querySelector("#movementForm").reset();
    document.querySelector("#movementMaterialId").value = item.id;
    document.querySelector("#movementMaterialLabel").textContent = `${item.name} · saldo atual ${number(item.quantity)} ${item.unit}`;
    document.querySelector("#movementDialog").showModal();
  }

  async function saveMovement(event) {
    event.preventDefault();
    const button = document.querySelector("#saveMovementButton");
    setBusy(button, true, "Registrando...");
    const { error } = await supabase.rpc("record_stock_movement", {
      p_material_id: document.querySelector("#movementMaterialId").value,
      p_movement_type: document.querySelector("#movementType").value,
      p_quantity: Number(document.querySelector("#movementQuantity").value),
      p_note: document.querySelector("#movementNote").value.trim() || null
    });
    setBusy(button, false);
    if (error) {
      showToast(`Não foi possível registrar: ${error.message}`, true);
      return;
    }
    document.querySelector("#movementDialog").close();
    showToast("Movimentação registrada.");
    await refreshData();
  }

  async function deleteMaterial(id) {
    const item = materials.find((material) => material.id === id);
    if (!item || !window.confirm(`Excluir “${item.name}”? O histórico de movimentações será mantido.`)) return;
    const { error } = await supabase.from("materials").delete().eq("id", id);
    if (error) {
      showToast(`Não foi possível excluir: ${error.message}`, true);
      return;
    }
    showToast("Material excluído.");
    await refreshData();
  }

  function exportCsv() {
    const columns = ["name", "sku", "category", "unit", "location", "quantity", "min_stock", "unit_cost"];
    const rows = [columns.join(","), ...materials.map((item) => columns.map((column) =>
      `"${String(item[column] ?? "").replaceAll('"', '""')}"`).join(","))];
    const blob = new Blob(["\ufeff", rows.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "spim-materiais.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  function showSection(hash) {
    const selected = ["#dashboard", "#materials", "#movements"].includes(hash) ? hash : "#dashboard";
    document.querySelectorAll(".page-section").forEach((section) => { section.hidden = `#${section.id}` !== selected; });
    document.querySelectorAll(".nav-link, .mobile-nav-link").forEach((link) => {
      link.classList.toggle("active", link.getAttribute("href") === selected);
    });
  }

  async function signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) showToast(`Não foi possível sair: ${error.message}`, true);
  }

  document.querySelector("#loginForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!supabase) return;
    const button = document.querySelector("#loginButton");
    setBusy(button, true, "Entrando...");
    const { error } = await supabase.auth.signInWithPassword({
      email: document.querySelector("#loginEmail").value.trim(),
      password: document.querySelector("#loginPassword").value
    });
    setBusy(button, false);
    if (error) showToast(`Não foi possível entrar: ${error.message}`, true);
  });
  document.querySelector("#accessSignOut").addEventListener("click", signOut);
  document.querySelector("#signOutButton").addEventListener("click", signOut);
  document.querySelector("#mobileSignOut").addEventListener("click", signOut);
  document.querySelector("#materialForm").addEventListener("submit", saveMaterial);
  document.querySelector("#movementForm").addEventListener("submit", saveMovement);
  document.querySelector("#searchInput").addEventListener("input", applyMaterialFilters);
  document.querySelector("#lowStockFilter").addEventListener("change", applyMaterialFilters);
  document.querySelector("#exportButton").addEventListener("click", exportCsv);
  document.querySelectorAll("[data-open-material]").forEach((button) => button.addEventListener("click", () => openMaterial()));
  document.querySelectorAll("[data-close-dialog]").forEach((button) => button.addEventListener("click", () => button.closest("dialog").close()));
  document.addEventListener("click", (event) => {
    const edit = event.target.closest("[data-edit]");
    const move = event.target.closest("[data-move]");
    const remove = event.target.closest("[data-delete]");
    if (edit) openMaterial(materials.find((item) => item.id === edit.dataset.edit));
    if (move) openMovement(move.dataset.move);
    if (remove) deleteMaterial(remove.dataset.delete);
  });
  document.querySelectorAll(".nav-link, .mobile-nav-link").forEach((link) =>
    link.addEventListener("click", () => showSection(link.getAttribute("href"))));
  window.addEventListener("hashchange", () => showSection(window.location.hash));
  showSection(window.location.hash);

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    document.querySelector("#installButton").hidden = false;
  });
  document.querySelector("#installButton").addEventListener("click", async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = undefined;
    document.querySelector("#installButton").hidden = true;
  });
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("./service-worker.js").catch((error) => console.error("Falha ao registrar service worker:", error));
  }

  if (!configured || !window.supabase?.createClient) {
    document.querySelector("#setupNotice").hidden = false;
    document.querySelector("#loginForm").hidden = true;
    showView("auth");
    return;
  }
  supabase = window.supabase.createClient(config.supabaseUrl.replace(/\/$/, ""), config.supabaseAnonKey);
  supabase.auth.onAuthStateChange((_event, session) => {
    window.setTimeout(() => onSession(session), 0);
  });
  supabase.auth.getSession().then(({ data, error }) => {
    if (error) showToast(`Não foi possível recuperar a sessão: ${error.message}`, true);
    else onSession(data.session);
  });
})();
