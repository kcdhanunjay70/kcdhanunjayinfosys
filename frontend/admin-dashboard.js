const token = localStorage.getItem("adminToken") || localStorage.getItem("token");
const socket = window.io && token ? io({ auth: { token } }) : { on() {} };

if (!token) {
    alert("Please login as admin first");
    window.location.href = "login.html";
}

function authHeaders(extra = {}) {
    return { ...extra, Authorization: "Bearer " + token };
}

async function api(path, options = {}) {
    const res = await fetch(path, {
        ...options,
        headers: authHeaders(options.headers || {})
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) throw new Error(data.message || "Request failed");
    return data;
}

function getStoredUser() {
    try {
        return JSON.parse(localStorage.getItem("user") || "null");
    } catch {
        localStorage.removeItem("user");
        return null;
    }
}

async function requireAdmin() {
    const data = await api("/api/auth/verify");
    const user = data.user || getStoredUser();

    if (String(user?.role || "").toLowerCase() !== "admin") {
        localStorage.removeItem("adminToken");
        localStorage.removeItem("token");
        localStorage.removeItem("user");
        alert("Please login as admin first");
        window.location.href = "login.html";
        return false;
    }

    localStorage.setItem("user", JSON.stringify(user));
    return true;
}

async function loadSection(loader, label) {
    try {
        await loader();
    } catch (err) {
        console.error(`${label} failed:`, err);
        alert(`${label}: ${err.message}`);
    }
}

async function createExam() {
    const format = examFormatSelect.value;
    const examType = jeePaperFormats.has(format) ? "jee main" : format;
    try {
        await api("/api/admin/create-exam", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                title: document.getElementById("title").value,
                subject: document.getElementById("subject").value,
                ...(examType && {type: examType}),
                duration: document.getElementById("duration").value,
                total_marks: document.getElementById("total_marks").value || 0,
                access_type: document.getElementById("newExamAccess").value
            })
        });
        alert("Exam created");
        loadExams();
    } catch (err) {
        alert(err.message);
    }
}

async function addQuestion() {
    try {
        await api("/api/admin/add-questions", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                exam_id: document.getElementById("exam_id").value,
                question: document.getElementById("question").value,
                option_a: document.getElementById("a").value,
                option_b: document.getElementById("b").value,
                option_c: document.getElementById("c").value,
                option_d: document.getElementById("d").value,
                correct_answer: document.getElementById("answer").value
            })
        });
        alert("Question added");
    } catch (err) {
        alert(err.message);
    }
}

async function setSelectedExamLock(locked) {
    const select = document.getElementById("uploadExam");
    if (!select.value) return alert("Choose an exam first.");
    const title = select.selectedOptions[0].textContent;
    if (locked && !confirm(`Lock ${title} and close its running attempts? Saved answers will be retained. Students can start a new attempt after release.`)) return;
    const buttons = ["lockSelectedExam", "releaseSelectedExam"].map(id => document.getElementById(id));
    const status = document.getElementById("selectedExamLockStatus");
    buttons.forEach(button => { button.disabled = true; });
    try {
        const result = await api(`/api/admin/exams/${encodeURIComponent(select.value)}/lock`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ locked })
        });
        status.textContent = locked ? `${title} locked. Attempts closed: ${result.closed}.` : `${title} released.`;
    } catch (error) {
        status.textContent = error.message;
    } finally {
        buttons.forEach(button => { button.disabled = false; });
    }
}

document.getElementById("lockSelectedExam").addEventListener("click", () => setSelectedExamLock(true));
document.getElementById("releaseSelectedExam").addEventListener("click", () => setSelectedExamLock(false));

async function uploadQuestions(replaceExisting = false) {
    const examSelect = document.getElementById("uploadExam");
    const examId = examSelect.value;
    const fileInput = document.getElementById("jsonFile");
    const file = fileInput.files[0];
    if (!examId || !file) {
        alert("Select exam and JSON file");
        return;
    }

    if (replaceExisting && !confirm("Replace all questions for " + examSelect.selectedOptions[0].textContent + " using " + file.name + "?")) {
        return;
    }

    const formData = new FormData();
    formData.append("exam_id", examId);
    formData.append("file", file);
    if (replaceExisting) formData.append("mode", "replace");

    const buttons = ["uploadQuestionsButton", "replaceQuestionsButton"].map(id => document.getElementById(id));
    buttons.forEach(button => { button.disabled = true; });
    try {
        const data = await api("/api/admin/upload-questions", {
            method: "POST",
            body: formData
        });
        alert(data.message);
        fileInput.value = "";
        await loadExams();
        examSelect.value = examId;
    } catch (err) {
        alert(err.message);
    } finally {
        buttons.forEach(button => { button.disabled = false; });
    }
}

async function uploadTypedQuestions() {
    const examId = document.getElementById("bulkExam").value;
    const bulkText = document.getElementById("bulkQuestions").value;

    if (!examId || !bulkText.trim()) {
        alert("Select exam and type questions first");
        return;
    }

    try {
        const data = await api("/api/admin/bulk-questions", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                exam_id: examId,
                bulk_text: bulkText
            })
        });
        alert(data.message);
        document.getElementById("bulkQuestions").value = "";
        loadExams();
    } catch (err) {
        alert(err.message);
    }
}

function addAuthToTemplate(event) {
    event.preventDefault();
    fetch("/api/admin/questions-template", {
        headers: authHeaders()
    })
        .then((res) => res.blob())
        .then((blob) => {
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            link.download = "question-upload-template.json";
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        })
        .catch(() => alert("JSON template download failed"));
    return false;
}

const examInventory = {
    exams: [],
    offset: 0,
    pageSize: 20,
    bulkBusy: false,
    selectedIds: new Set(),
};

function inventoryExamLink(exam) {
    const params = new URLSearchParams({
        access: exam.access_type === "free" ? "free" : "paid",
        exam_id: exam.id,
        type: exam.type || "",
    });
    if (exam.mock) params.set("mock", exam.mock);
    return "/exam.html?" + params;
}

function inventoryStatus(exam) {
    return exam.is_archived ? "archived" : exam.is_locked ? "locked" : "active";
}

function refreshExamInventory(exams) {
    examInventory.exams = exams;
    const available = new Set(exams.map(exam => exam.id));
    for (const id of examInventory.selectedIds) {
        if (!available.has(id)) examInventory.selectedIds.delete(id);
    }
    const select = document.getElementById("inventoryType");
    const selected = select.value;
    const counts = new Map();
    for (const exam of exams) {
        const type = exam.type || "Unspecified";
        counts.set(type, (counts.get(type) || 0) + 1);
    }
    select.replaceChildren(new Option("All types · " + counts.size, ""));
    for (const [type, count] of [...counts].sort(([a], [b]) => a.localeCompare(b))) {
        select.add(new Option(type + " · " + count, type));
    }
    if (counts.has(selected)) select.value = selected;
    renderExamInventory();
}

function renderExamInventory() {
    const field = id => document.getElementById(id);
    const query = field("inventorySearch").value.trim().toLowerCase();
    const type = field("inventoryType").value;
    const access = field("inventoryAccess").value;
    const status = field("inventoryStatus").value;
    const eligible = examInventory.exams.filter(exam => type && exam.type === type && !exam.is_archived);
    const locked = eligible.filter(exam => exam.is_locked).length;
    field("inventoryLockType").disabled = examInventory.bulkBusy || eligible.length === locked;
    field("inventoryReleaseType").disabled = examInventory.bulkBusy || locked === 0;
    field("inventoryBulkScope").textContent = type
        ? `${eligible.length} non-archived exams across this type · ${locked} locked · independent of other filters`
        : "Select an exam type to manage its exams.";
    const matching = examInventory.exams.filter(exam =>
        (!type || (exam.type || "Unspecified") === type) &&
        (!access || exam.access_type === access) &&
        (!status || inventoryStatus(exam) === status) &&
        (!query || [exam.title, exam.type, exam.subject, exam.id]
            .some(value => String(value || "").toLowerCase().includes(query)))
    );
    const {pageSize} = examInventory;
    const last = Math.max(0, Math.ceil(matching.length / pageSize) - 1);
    const offset = examInventory.offset = Math.min(examInventory.offset, last);
    const body = field("inventoryRows");
    body.replaceChildren();
    const page = matching.slice(offset * pageSize, (offset + 1) * pageSize);
    const selectable = page;
    const pageBox = field("inventorySelectPage");
    const selectedOnPage = selectable.filter(exam => examInventory.selectedIds.has(exam.id)).length;
    pageBox.checked = selectable.length > 0 && selectedOnPage === selectable.length;
    pageBox.indeterminate = selectedOnPage > 0 && !pageBox.checked;
    pageBox.disabled = !selectable.length || examInventory.bulkBusy;
    pageBox.onchange = () => {
        for (const exam of selectable) {
            if (pageBox.checked) examInventory.selectedIds.add(exam.id);
            else examInventory.selectedIds.delete(exam.id);
        }
        renderExamInventory();
        pageBox.focus();
    };
    const selected = examInventory.exams.filter(exam => examInventory.selectedIds.has(exam.id));
    field("inventoryAccessSelection").textContent = selected.length + " selected";
    field("inventorySetFree").disabled = examInventory.bulkBusy || !selected.some(exam => !exam.is_archived && exam.access_type !== "free");
    field("inventorySetPaid").disabled = examInventory.bulkBusy || !selected.some(exam => !exam.is_archived && exam.access_type !== "paid");
    const selectedArchived = selected.filter(exam => exam.is_archived);
    const selectedActive = selected.filter(exam => !exam.is_archived);

    field("inventoryAccessSelection").textContent =
        `${selected.length} selected (${selectedActive.length} non-archived, ${selectedArchived.length} archived)`;

    field("inventorySelectFiltered").disabled =
        examInventory.bulkBusy || !matching.length ||
        matching.every(exam => examInventory.selectedIds.has(exam.id));

    field("inventoryClearSelection").disabled =
        examInventory.bulkBusy || !selected.length;

    field("inventoryBulkArchive").disabled =
        examInventory.bulkBusy || !selectedActive.length;

    field("inventoryBulkRestore").disabled =
        examInventory.bulkBusy || !selectedArchived.length;

    field("inventoryBulkDelete").disabled =
        examInventory.bulkBusy || !selectedArchived.length;

    field("inventorySelectFiltered").onclick = () => {
        if (examInventory.bulkBusy) return;
        for (const exam of matching) {
            examInventory.selectedIds.add(exam.id);
        }
        renderExamInventory();
    };

    field("inventoryClearSelection").onclick = () => {
        if (examInventory.bulkBusy) return;
        examInventory.selectedIds.clear();
        renderExamInventory();
    };

    for (const id of [
        "inventorySearch", "inventoryType",
        "inventoryAccess", "inventoryStatus"
    ]) {
        field(id).disabled = examInventory.bulkBusy;
    }

    for (const exam of page) {
        const row = body.insertRow();
        const box = document.createElement("input");
        box.type = "checkbox";
        box.id = "inventory-select-" + exam.id;
        box.setAttribute("aria-label", "Select " + (exam.title || exam.id));
        box.checked = examInventory.selectedIds.has(exam.id);
        box.disabled = examInventory.bulkBusy;
        box.addEventListener("change", () => {
            if (box.checked) examInventory.selectedIds.add(exam.id);
            else examInventory.selectedIds.delete(exam.id);
            renderExamInventory();
            field(box.id)?.focus();
        });
        row.insertCell().append(box);
        const name = document.createElement("th");
        name.scope = "row";
        const link = document.createElement("a");
        link.textContent = exam.title || "Untitled exam";
        link.href = inventoryExamLink(exam);
        link.target = "_blank";
        link.rel = "noopener";
        name.append(link);
        const id = document.createElement("div");
        id.className = "muted";
        id.textContent = exam.id;
        name.append(id);
        row.append(name);
        for (const value of [
            exam.type || "Unspecified", exam.subject || "—", exam.question_count ?? 0,
            exam.total_marks ?? "—", exam.duration ?? "—",
            (exam.access_type || "—").toUpperCase(), inventoryStatus(exam).toUpperCase()
        ]) row.insertCell().textContent = value;
    }
    if (!matching.length) {
        const cell = body.insertRow().insertCell();
        cell.colSpan = 9;
        cell.textContent = "No exams match these filters.";
    }
    field("inventorySummary").textContent = matching.length + " of " + examInventory.exams.length + " exams";
    field("inventoryPage").textContent = matching.length ? "Page " + (offset + 1) + " of " + (last + 1) : "";
    field("inventoryPrev").disabled = offset === 0;
    field("inventoryNext").disabled = offset >= last;
}

for (const id of ["inventorySearch", "inventoryType", "inventoryAccess", "inventoryStatus"]) {
    document.getElementById(id).addEventListener(id === "inventorySearch" ? "input" : "change", () => {
        examInventory.offset = 0;
        examInventory.selectedIds.clear();
        renderExamInventory();
    });
}
for (const [id, delta] of [["inventoryPrev", -1], ["inventoryNext", 1]]) {
    document.getElementById(id).addEventListener("click", () => {
        examInventory.offset = Math.max(0, examInventory.offset + delta);
        renderExamInventory();
    });
}

for (const [id, locked] of [["inventoryLockType", true], ["inventoryReleaseType", false]]) {
    document.getElementById(id).addEventListener("click", async () => {
        const select = document.getElementById("inventoryType");
        const type = select.value;
        if (!type || examInventory.bulkBusy) return;
        const count = examInventory.exams.filter(exam =>
            exam.type === type && !exam.is_archived && Boolean(exam.is_locked) !== locked
        ).length;
        if (!count) return;
        const action = locked ? "Lock" : "Release";
        const note = locked ? " Running attempts will close and saved answers will be retained." : "";
        if (!confirm(`${action} all ${count} eligible exams in “${type}”?${note}`)) return;
        const result = document.getElementById("inventoryBulkResult");
        examInventory.bulkBusy = true;
        renderExamInventory();
        result.textContent = `${action} in progress…`;
        try {
            const data = await api("/api/admin/exams/lock-by-type", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ type, locked })
            });
            result.textContent = `${type} · ${data.changed} exams ${locked ? "locked" : "released"}.` +
                (locked ? ` Running attempts closed: ${data.closed}.` : "");
            await loadExams();
        } catch (error) {
            result.textContent = error.message;
        } finally {
            examInventory.bulkBusy = false;
            renderExamInventory();
        }
    });
}

for (const [id, access] of [["inventorySetFree", "free"], ["inventorySetPaid", "paid"]]) {
    document.getElementById(id).addEventListener("click", async () => {
        if (examInventory.bulkBusy) return;
        const ids = examInventory.exams.filter(exam => !exam.is_archived && examInventory.selectedIds.has(exam.id)).map(exam => exam.id);
        const changed = examInventory.exams.filter(exam =>
            !exam.is_archived && examInventory.selectedIds.has(exam.id) && exam.access_type !== access
        ).length;
        if (!changed || !confirm(`Set ${ids.length} selected exam(s) to ${access.toUpperCase()}? ${changed} will change.`)) return;
        const result = document.getElementById("inventoryBulkResult");
        examInventory.bulkBusy = true;
        renderExamInventory();
        result.textContent = "Updating exam access…";
        try {
            const data = await api("/api/admin/exams/access-selected", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ exam_ids: ids, access_type: access })
            });
            examInventory.selectedIds.clear();
            result.textContent = `${data.changed} exam(s) set to ${access.toUpperCase()}.`;
            await loadExams();
        } catch (error) {
            result.textContent = error.message;
        } finally {
            examInventory.bulkBusy = false;
            renderExamInventory();
        }
    });
}

async function inventoryBulkRequest(path, body) {
    return api(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
    });
}

function inventoryBulkReport(action, items, titles) {
    const result = document.getElementById("inventoryBulkResult");

    const success = items.filter(item => item.status === "success");
    const skipped = items.filter(item => item.status === "skipped");
    const failed = items.filter(item => item.status === "failed");
    const unknown = items.filter(item => item.status === "unknown");

    result.replaceChildren();

    const summary = document.createElement("strong");
    summary.textContent =
        `${action}: ${success.length} successful, ` +
        `${skipped.length} skipped, ${failed.length} failed, ` +
        `${unknown.length} unverified.`;

    result.append(summary);

    const details = document.createElement("details");
    const heading = document.createElement("summary");
    heading.textContent = "View individual exam report";
    details.append(heading);

    const list = document.createElement("ul");

    for (const item of items) {
        const li = document.createElement("li");
        li.textContent =
            `${titles.get(item.id) || item.id}: ` +
            `${item.status.toUpperCase()} - ${item.message || ""}`;

        list.append(li);
    }

    details.append(list);
    result.append(details);
}

function showInventoryResultPopup(action, items, refreshed) {
    const success = items.filter(
        x => x.status === "success"
    ).length;

    const skipped = items.filter(
        x => x.status === "skipped"
    ).length;

    const failed = items.filter(
        x => x.status === "failed"
    ).length;

    const unknown = items.length -
        success - skipped - failed;

    const allSuccess = items.length > 0 &&
        success === items.length && refreshed;

    const state = allSuccess ? "success" :
        failed === items.length && items.length > 0
            ? "error" : "warning";

    const labels = {
        archive: "Bulk Archive",
        restore: "Bulk Restore",
        delete: "Permanent Deletion"
    };

    const verbs = {
        archive: "archived",
        restore: "restored",
        delete: "permanently deleted"
    };

    const dialog = document.getElementById(
        "inventoryResultDialog"
    );

    dialog.dataset.state = state;

    document.getElementById(
        "inventoryPopupIcon"
    ).textContent =
        state === "success" ? "\u2713" :
        state === "error" ? "\u2715" : "!";

    document.getElementById(
        "inventoryPopupTitle"
    ).textContent =
        labels[action] +
        (allSuccess ? " Successful" :
         state === "error" ? " Failed" : " Report");

    document.getElementById(
        "inventoryPopupMessage"
    ).textContent =
        `${success} exam(s) ${verbs[action]} successfully.`;

    const details = [
        `${skipped} skipped`,
        `${failed} failed`,
        `${unknown} unverified`
    ];

    if (action === "delete") {
        details.push(
            "Payment records and student accounts are retained."
        );
    }

    if (!refreshed) {
        details.push(
            "Inventory refresh failed. Reload the page before another operation."
        );
    }

    if (unknown > 0) {
        details.push(
            "Some outcomes are unverified. Check the inventory before retrying."
        );
    }

    document.getElementById(
        "inventoryPopupDetails"
    ).textContent = details.join("\n");

    if (!dialog.open) {
        dialog.showModal();
    }
}

function validateInventoryBatch(data, ids, preview = false) {
    const allowed = preview
        ? ["eligible", "skipped"]
        : ["success", "skipped", "failed"];

    if (!data || data.success !== true ||
        !Array.isArray(data.items) ||
        data.items.length !== ids.length) {
        throw new Error("Invalid bulk response");
    }

    const requested = new Set(ids);
    const returned = new Set();

    for (const item of data.items) {
        if (!item ||
            !requested.has(item.id) ||
            returned.has(item.id) ||
            !allowed.includes(item.status)) {
            throw new Error("Invalid exam ID or response status");
        }

        returned.add(item.id);

        if (preview && item.status === "eligible") {
            const keys = [
                "exams",
                "questions",
                "sessions",
                "results",
                "completions",
                "studentAccess"
            ];

            if (!item.counts ||
                item.counts.exams !== 1 ||
                keys.some(key =>
                    !Number.isSafeInteger(item.counts[key]) ||
                    item.counts[key] < 0
                )) {
                throw new Error("Invalid deletion preview counts");
            }
        }
    }

    if (preview && data.paymentsRetained !== true) {
        throw new Error("Payment retention could not be verified");
    }

    return data.items;
}

async function runInventoryBulkAction(action) {
    if (examInventory.bulkBusy) return;

    const selected = examInventory.exams.filter(exam =>
        examInventory.selectedIds.has(exam.id)
    );

    const candidates = selected.filter(exam =>
        action === "archive" ? !exam.is_archived : exam.is_archived
    );

    if (!candidates.length) return;

    const titles = new Map(
        candidates.map(exam => [exam.id, exam.title || exam.id])
    );

    const result = document.getElementById("inventoryBulkResult");
    const items = [];

    let ids = candidates.map(exam => exam.id);
    let completed = 0;
    let executionStarted = false;
    let inventoryRefreshed = false;
    const progress = document.getElementById(
        "inventoryBulkProgress"
    );

    const batchSize = 10;

    examInventory.bulkBusy = true;
    renderExamInventory();

    try {
        if (action === "delete") {
            const preview = [];

            for (let i = 0; i < ids.length; i += batchSize) {
                result.textContent =
                    `Checking deletion eligibility: ${i}/${ids.length}`;

                const data = await inventoryBulkRequest(
                    "/api/admin/exams/bulk-delete-preview",
                    { exam_ids: ids.slice(i, i + batchSize) }
                );

                preview.push(...validateInventoryBatch(
                    data,
                    ids.slice(i, i + batchSize),
                    true
                ));
            }

            const eligible = preview.filter(
                item => item.status === "eligible"
            );

            const blocked = preview.filter(
                item => item.status !== "eligible"
            );

            items.push(...blocked);

            if (!eligible.length) {
                inventoryBulkReport("Delete preview", items, titles);
                alert("No selected exams are eligible for permanent deletion.");
                return;
            }

            const totals = {
                exams: 0,
                questions: 0,
                sessions: 0,
                results: 0,
                completions: 0,
                studentAccess: 0
            };

            for (const item of eligible) {
                for (const key of Object.keys(totals)) {
                    totals[key] += Number(item.counts?.[key] || 0);
                }
            }

            const names = eligible.slice(0, 15)
                .map(item => "- " + (item.title || item.id))
                .join("\n");

            const extra = eligible.length > 15
                ? `\n...and ${eligible.length - 15} more exams`
                : "";

            const warning = [
                "PERMANENT BULK DELETE",
                "",
                `Exams: ${totals.exams}`,
                `Questions: ${totals.questions}`,
                `Attempts: ${totals.sessions}`,
                `Results: ${totals.results}`,
                `Completion records: ${totals.completions}`,
                `Student access entries: ${totals.studentAccess}`,
                `Blocked exams: ${blocked.length}`,
                "",
                names + extra,
                "",
                "Payment records and student accounts are retained.",
                "Preview counts may change before execution.",
                "This action cannot be undone.",
                "",
                "Type DELETE to permanently delete eligible exams."
            ].join("\n");

            const confirmation = prompt(warning);

            if (confirmation !== "DELETE") {
                result.textContent = "Permanent deletion cancelled.";
                return;
            }

            ids = eligible.map(item => item.id);

        } else {
            const label = action === "archive" ? "Archive" : "Restore";

            if (!confirm(
                `${label} ${ids.length} eligible selected exam(s)?`
            )) {
                result.textContent = `${label} cancelled.`;
                return;
            }
        }

        executionStarted = true;
        progress.max = ids.length;
        progress.value = 0;
        progress.hidden = false;

        for (let i = 0; i < ids.length; i += batchSize) {
            const batch = ids.slice(i, i + batchSize);

            result.textContent =
                `${action.toUpperCase()} in progress: ${i}/${ids.length}`;

            try {
                const data = action === "delete"
                    ? await inventoryBulkRequest(
                        "/api/admin/exams/bulk-delete",
                        {
                            exam_ids: batch,
                            confirmation: "DELETE"
                        }
                    )
                    : await inventoryBulkRequest(
                        "/api/admin/exams/bulk-archive",
                        {
                            exam_ids: batch,
                            is_archived: action === "archive"
                        }
                    );

                if (!Array.isArray(data.items) ||
                    data.items.length !== batch.length ||
                    new Set(data.items.map(item => item.id)).size !== batch.length ||
                    data.items.some(item => !batch.includes(item.id))) {
                    throw new Error("Incomplete batch response");
                }

                validateInventoryBatch(data, batch);

                if (action === "delete" &&
                    data.paymentsRetained !== true) {
                    throw new Error("Payment retention unverified");
                }

                items.push(...data.items);

                for (const item of data.items) {
                    if (item.status === "success") {
                        examInventory.selectedIds.delete(item.id);
                    }
                }

                completed += batch.length;
                progress.value = completed;

            } catch (error) {
                for (const id of batch) {
                    items.push({
                        id,
                        status: "unknown",
                        message: "Request outcome unverified. Refresh before retrying."
                    });
                }

                completed += batch.length;
                progress.value = completed;

                for (const id of ids.slice(completed)) {
                    items.push({
                        id,
                        status: "skipped",
                        message: "Not attempted after interrupted batch"
                    });
                }

                break;
            }
        }

        inventoryBulkReport(action.toUpperCase(), items, titles);

    } catch (error) {
        result.textContent = error.message;

    } finally {
        if (executionStarted) {
            try {
                await loadExams();
                inventoryRefreshed = true;
            } catch (error) {
                const warning = document.createElement("p");
                warning.textContent =
                    "Inventory refresh failed. Reload the page before another operation.";
                result.append(warning);
                examInventory.selectedIds.clear();
            }
        }

        progress.hidden = true;

        if (executionStarted && !inventoryRefreshed) {
            examInventory.selectedIds.clear();
            examInventory.bulkBusy = true;
        } else {
            examInventory.bulkBusy = false;
        }

        renderExamInventory();

        if (executionStarted) {
            showInventoryResultPopup(
                action, items, inventoryRefreshed
            );
        }
    }
}

for (const [id, action] of [
    ["inventoryBulkArchive", "archive"],
    ["inventoryBulkRestore", "restore"],
    ["inventoryBulkDelete", "delete"]
]) {
    document.getElementById(id).addEventListener(
        "click",
        () => runInventoryBulkAction(action)
    );
}

async function loadExams() {
    let data;
    try {
        data = await api("/api/admin/exams?scope=all");
    } catch (error) {
        document.getElementById("inventorySummary").textContent = "Could not load the exam inventory.";
        throw error;
    }
    refreshExamInventory(data.exams);
    const studentAccessExams = document.getElementById("studentAccessExams");
    const savedSelections = new Set([...studentAccessExams.selectedOptions].map(option => option.value));
    studentAccessExams.replaceChildren(...data.exams.filter(exam => !exam.is_archived).map(exam =>
        new Option(exam.title + " · " + exam.access_type.toUpperCase(), exam.id, false, savedSelections.has(exam.id))
    ));
    updateStudentExamAccessButtons();
    document.getElementById("examCount").innerText = data.exams.length;

    const options = data.exams
        .map((e) => `<option value="${escapeAttribute(e.id)}">${escapeHtml(e.id)} - ${escapeHtml(e.title)}</option>`)
        .join("");

    document.getElementById("exam_id").innerHTML = options;
    document.getElementById("uploadExam").innerHTML = options;
    document.getElementById("bulkExam").innerHTML = options;

    document.getElementById("examList").innerHTML = data.exams.map((e) => `
        <div class="row">
            <strong>${escapeHtml(e.title)}</strong>
            <div class="muted">ID: ${escapeHtml(e.id)} | Type: ${escapeHtml(e.type || "-")} | Subject: ${escapeHtml(e.subject || "-")} | Duration: ${escapeHtml(e.duration)} mins | Questions: ${escapeHtml(e.question_count || 0)}</div>
            <div class="muted">Access: <strong>${e.access_type === 'free' ? 'FREE' : 'PAID'}</strong> | Status: <strong>${e.is_archived ? 'ARCHIVED' : 'ACTIVE'}</strong></div>
            <div class="inline-form" style="margin:10px 0;">
                <input id="exam-title-${safeId(e.id)}" value="${escapeAttribute(e.title || '')}" placeholder="Exam Title" aria-label="Exam title">
                <input id="exam-subject-${safeId(e.id)}" value="${escapeAttribute(e.subject || '')}" placeholder="Subject" aria-label="Exam subject">
                <button class="mini-btn" onclick="saveExamDetails(decodeURIComponent('${safeId(e.id)}'))">Save Changes</button>
                <button class="${e.is_archived ? 'mini-btn' : 'mini-danger'}" onclick="toggleExamArchive(decodeURIComponent('${safeId(e.id)}'),${!e.is_archived})">${e.is_archived ? 'Restore Exam' : 'Archive Exam'}</button>
            </div>
            <div class="row-actions">
                <select aria-label="Access type for ${escapeAttribute(e.title)}" id="access-${safeId(e.id)}" style="max-width:220px"><option value="paid" ${e.access_type !== 'free' ? 'selected' : ''}>PAID</option><option value="free" ${e.access_type === 'free' ? 'selected' : ''}>FREE</option></select>
                <button class="mini-danger" onclick="deleteExam(decodeURIComponent('${safeId(e.id)}'), document.getElementById('exam-title-${safeId(e.id)}').value)">Delete Exam</button>
                <button class="mini-btn" onclick="saveExamAccess(decodeURIComponent('${safeId(e.id)}'))">Save Access</button>
                <a class="mini-btn" href="${escapeAttribute(inventoryExamLink(e))}" target="_blank" rel="noopener">Open Exam</a>
                ${e.qa_test_access && !e.is_archived ? qaTestAccessButton(e) : ''}
            </div>
        </div>
    `).join("");
}

function qaTestAccessButton(exam) {
    const expires = Date.parse(exam.qa_test_access.expires_at);
    const active = expires > Date.now();
    const label = active ? 'Revoke test access' : 'Grant test access for 30 min';
    return `<button class="mini-btn" type="button" onclick="setQaTestAccess(this, decodeURIComponent('${safeId(exam.id)}'), ${!active})">${label}</button>` +
        (active ? `<span class="muted">DhanunjAI access until ${escapeHtml(new Date(expires).toLocaleTimeString())}</span>` : '');
}

async function setQaTestAccess(button, examId, enabled) {
    button.disabled = true;
    try {
        await api('/api/admin/exams/' + encodeURIComponent(examId) + '/qa-test-access', {
            method: 'PATCH', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({enabled}),
        });
        await loadExams();
    } catch (error) {
        alert(error.message);
        button.disabled = false;
    }
}

async function deleteExam(examId, examTitle) {
    const confirmed = prompt(
        `PERMANENT DELETE: ${examTitle}\n\nQuestions, attempts and results will be removed. Payments are retained.\nType DELETE to confirm:`
    );

    if (confirmed !== "DELETE") return;

    try {
        const result = await api(
            `/api/admin/exams/${encodeURIComponent(examId)}`,
            { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmation: confirmed }) }
        );
        alert(result.message);
        await loadExams();
    } catch (error) {
        alert(error.message);
    }
}
async function saveExamDetails(examId) {
    const title = document.getElementById(`exam-title-${safeId(examId)}`).value.trim();
    const subject = document.getElementById(`exam-subject-${safeId(examId)}`).value.trim();

    if (!title) {
        alert('Exam title is required');
        return;
    }

    if (!confirm('Save exam title and subject corrections?')) return;

    try {
        await api(`/api/admin/exams/${encodeURIComponent(examId)}/edit`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title, subject })
        });
        await loadExams();
        alert('Exam details updated successfully');
    } catch (err) {
        alert(err.message);
    }
}

async function toggleExamArchive(examId, isArchived) {
    const action = isArchived ? 'ARCHIVE' : 'RESTORE';

    if (!confirm(`${action} this exam? Existing results and payments will be preserved.`)) return;

    try {
        await api(`/api/admin/exams/${encodeURIComponent(examId)}/archive`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ is_archived: isArchived })
        });
        await loadExams();
        alert(`Exam ${isArchived ? 'archived' : 'restored'} successfully`);
    } catch (err) {
        alert(err.message);
    }
}
async function saveExamAccess(examId) {
    const access_type = document.getElementById(`access-${safeId(examId)}`).value;
    if (!confirm(`Set this exam to ${access_type.toUpperCase()}?`)) return;
    try {
        await api(`/api/admin/exams/${encodeURIComponent(examId)}/access`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ access_type })
        });
        await loadExams();
        alert(`Exam access updated to ${access_type.toUpperCase()}`);
    } catch (err) { alert(err.message); }
}

async function loadDatabaseSummary() {
    const data = await api("/api/admin/database-summary");
    const message = document.getElementById("databaseStatusMessage");
    const list = document.getElementById("databaseSummary");
    const collections = data.collections || [];

    if (message) {
        message.textContent = `Connected database: ${data.databaseName || "MongoDB"}. Exam collection counts are shown below.`;
    }
    if (!list) return;

    list.classList.remove("list");
    list.innerHTML = collections.length ? `
        <div class="table-wrap">
            <table class="data-table">
                <thead>
                    <tr>
                        <th>Collection</th>
                        <th>Records</th>
                        <th>What It Shows</th>
                    </tr>
                </thead>
                <tbody>
                    ${collections.map((item) => `
                        <tr>
                            <td><strong>${escapeHtml(item.label || item.key || "-")}</strong></td>
                            <td>${Number(item.count || 0)}</td>
                            <td class="muted">${escapeHtml(item.note || "-")}</td>
                        </tr>
                    `).join("")}
                </tbody>
            </table>
        </div>
    ` : `<div class="muted">No database summary available.</div>`;
}

function selectedStudentIds() {
    return Array.from(
        document.querySelectorAll(".bulk-student-checkbox:checked")
    ).map((checkbox) => checkbox.value);
}

let studentExamAccessBusy = false;
function updateStudentExamAccessButtons() {
    const students = selectedStudentIds().length;
    const exams = document.getElementById("studentAccessExams").selectedOptions.length;
    const disabled = studentExamAccessBusy || !students || !exams || students > 100 || exams > 100;
    for (const id of ["studentSetFree", "studentSetPaid", "studentSetDefault"]) {
        document.getElementById(id).disabled = disabled;
    }
}

document.getElementById("studentAccessExams").addEventListener("change", updateStudentExamAccessButtons);
for (const [id, access] of [["studentSetFree", "free"], ["studentSetPaid", "paid"], ["studentSetDefault", "default"]]) {
    document.getElementById(id).addEventListener("click", async () => {
        const studentIds = selectedStudentIds();
        const examIds = [...document.getElementById("studentAccessExams").selectedOptions].map(option => option.value);
        const mode = access === "default" ? "the exam setting" : access.toUpperCase();
        if (studentExamAccessBusy || !studentIds.length || !examIds.length ||
            !confirm(`Use ${mode} for ${studentIds.length} student(s) across ${examIds.length} exam(s)?`)) return;
        const result = document.getElementById("studentAccessResult");
        studentExamAccessBusy = true;
        updateStudentExamAccessButtons();
        try {
            const data = await api("/api/admin/student-exam-access", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ student_ids: studentIds, exam_ids: examIds, access_type: access })
            });
            result.textContent = `Updated ${data.students} student(s) across ${data.exams} exam(s).`;
        } catch (error) {
            result.textContent = error.message;
        } finally {
            studentExamAccessBusy = false;
            updateStudentExamAccessButtons();
        }
    });
}

function updateSelectedStudentCount() {
    updateStudentExamAccessButtons();
    const count = selectedStudentIds().length;
    const shown = document.querySelectorAll(".bulk-student-checkbox").length;
    const selectAll = document.getElementById("selectAllStudents");
    selectAll.disabled = shown === 0;
    selectAll.checked = count > 0 && count === Math.min(shown, 100);
    selectAll.indeterminate = count > 0 && !selectAll.checked;
    document.getElementById("selectedStudentCount").textContent =
        `${count} student${count === 1 ? "" : "s"} selected`;
}

function selectAllStudents() {
    const checkboxes = Array.from(document.querySelectorAll(".bulk-student-checkbox"));
    checkboxes.forEach((checkbox, index) => {
        checkbox.checked = index < 100;
    });
    updateSelectedStudentCount();
    if (checkboxes.length > 100) {
        alert("Only the first 100 students were selected. Maximum 100 per operation.");
    }
}

function clearStudentSelection() {
    document.querySelectorAll(".bulk-student-checkbox").forEach((checkbox) => {
        checkbox.checked = false;
    });
    updateSelectedStudentCount();
}

let studentBulkBusy = false;

async function bulkUpdateStudents(action) {
    if (studentBulkBusy) return;
    const studentIds = selectedStudentIds();

    if (!studentIds.length) {
        alert("Select at least one student");
        return;
    }

    if (studentIds.length > 100) {
        alert("Select a maximum of 100 students per operation");
        return;
    }

    const deleting = action === "delete";
    const verb = deleting ? "permanently delete" : action;

    if (!confirm(`Are you sure you want to ${verb} ${studentIds.length} selected student account(s)?`)) {
        return;
    }

    studentBulkBusy = true;
    document.querySelectorAll("#bulkStudentControls button").forEach(button => {
        button.disabled = true;
    });

    try {
        const result = await api(deleting ? "/api/admin/students/bulk-delete" : "/api/admin/students/bulk-status", {
            method: deleting ? "POST" : "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                student_ids: studentIds,
                ...(deleting ? {} : { is_active: action === "enable" })
            })
        });

        await loadStudents();

        alert(deleting
            ? `Deleted ${result.deleted} of ${studentIds.length} selected student account(s).`
            : `${result.modified} student account(s) updated successfully`);
    } catch (err) {
        alert(err.message);
    } finally {
        studentBulkBusy = false;
        document.querySelectorAll("#bulkStudentControls button").forEach(button => {
            button.disabled = false;
        });
    }
}
let studentDateQuery = "";
let studentListRequest = 0;

async function applyStudentDateFilter(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const clear = event.submitter?.value === "clear";
    const { from, to } = form.elements;
    if (!clear && from.value && to.value && from.value > to.value) {
        alert("From date must be on or before To date.");
        return;
    }
    const query = new URLSearchParams();
    if (!clear && from.value) query.set("from", from.value);
    if (!clear && to.value) query.set("to", to.value);
    try {
        if (await loadStudents(query.toString()) && clear) form.reset();
    } catch (error) {
        alert(error.message);
    }
}

async function loadStudents(query = studentDateQuery) {
    const request = ++studentListRequest;
    const data = await api(query ? `/api/admin/students?${query}` : "/api/admin/students");
    if (request !== studentListRequest) return false;
    studentDateQuery = query;
    document.getElementById("studentCount").innerText = data.total ?? data.students.length;
    const count = data.filtered_total ?? data.total ?? data.students.length;
    const registrationLabel = query ? "registered in the selected dates" : "registered";
    const shown = data.students.length < count ? ` (showing latest ${data.students.length})` : "";
    document.getElementById("registeredStudentCount").textContent =
        `${count} student${count === 1 ? "" : "s"} ${registrationLabel}${shown}`;
    document.getElementById("students").innerHTML = data.students.map((s) => `
        <div class="row">
            <div class="row-top">
                <label><input type="checkbox" class="bulk-student-checkbox" value="${escapeAttribute(s.id)}" onchange="updateSelectedStudentCount()"> Select</label>
                <strong>${escapeHtml(s.name)}</strong>
                <span class="muted">${s.is_active === false ? "Disabled" : "Active"} | ${s.is_paid ? "Paid" : "Not paid"}</span>
            </div>
            <div class="muted">Login User ID: ${escapeHtml(s.username || "Legacy account (email/mobile login)")} | Email: ${escapeHtml(s.email || "-")} | Mobile: ${escapeHtml(s.phone || "-")}</div>
            <div class="muted">User ID: ${escapeHtml(s.id)} | Registered: ${escapeHtml(formatDate(s.created_at))}</div>
            <div class="muted">Password: ${escapeHtml(s.password_status || "Set securely")} (hidden for security)</div>
            ${s.location ? `<div class="muted">Location: ${[s.location.village, s.location.area, s.location.district, s.location.state].map(escapeHtml).join(', ')}</div>` : ''}
            <div class="muted">Paid Exams: ${(s.paid_exams || []).map((exam) => {
                const title = exam.exam_title || exam.exam_type || 'Unknown exam';
                const mock = String(exam.mock ?? '').trim();
                return escapeHtml(mock ? title + ' \u2014 Mock ' + mock : title);
            }).join(", ") || "None"}</div>
            <div class="inline-form" style="margin:10px 0 0;">
                <input id="name-${safeId(s.id)}" value="${escapeAttribute(s.name || "")}" placeholder="Name">
                <input id="email-${safeId(s.id)}" value="${escapeAttribute(s.email || "")}" placeholder="Email">
                <input id="phone-${safeId(s.id)}" value="${escapeAttribute(s.phone || "")}" placeholder="Mobile">
                <input id="password-${safeId(s.id)}" type="password" placeholder="New password">
            </div>
            <div class="row-actions">
                <button class="mini-btn" onclick="saveStudent(decodeURIComponent('${safeId(s.id)}'))">Save</button>
                <button class="mini-btn" onclick="resetStudentPassword(decodeURIComponent('${safeId(s.id)}'))">Reset Password</button>
                <button class="mini-btn" onclick="releaseStudentSession(decodeURIComponent('${safeId(s.id)}'))">Release Login</button>
                <button class="mini-btn" onclick="toggleStudent(decodeURIComponent('${safeId(s.id)}'), ${s.is_active === false ? "true" : "false"})">${s.is_active === false ? "Enable" : "Disable"}</button>
                <button class="mini-danger" onclick="deleteStudent(decodeURIComponent('${safeId(s.id)}'))">Delete</button>
            </div>
        </div>
    `).join("");
    updateSelectedStudentCount();
    return true;
}

async function createStudent() {
    const name = document.getElementById("studentName").value.trim();
    const email = document.getElementById("studentEmail").value.trim();
    const phone = document.getElementById("studentPhone").value.trim();
    const password = document.getElementById("studentPassword").value.trim();

    try {
        await api("/api/admin/students", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name, email, phone, password })
        });
        document.getElementById("studentName").value = "";
        document.getElementById("studentEmail").value = "";
        document.getElementById("studentPhone").value = "";
        document.getElementById("studentPassword").value = "";
        await loadStudents();
        alert("Student account created");
    } catch (err) {
        alert(err.message);
    }
}

async function saveStudent(studentId) {
    try {
        await api(`/api/admin/students/${studentId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                name: document.getElementById(`name-${safeId(studentId)}`).value,
                email: document.getElementById(`email-${safeId(studentId)}`).value,
                phone: document.getElementById(`phone-${safeId(studentId)}`).value
            })
        });
        await loadStudents();
        alert("Student account updated");
    } catch (err) {
        alert(err.message);
    }
}

async function resetStudentPassword(studentId) {
    const password = document.getElementById(`password-${safeId(studentId)}`).value.trim();
    if (!password) {
        alert("Enter new password first");
        return;
    }

    try {
        await api(`/api/admin/students/${studentId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ password })
        });
        await loadStudents();
        alert("Password reset successfully");
    } catch (err) {
        alert(err.message);
    }
}

async function releaseStudentSession(studentId) {
    if (!confirm("Release this student's login? Confirm their identity first. They will need to sign in again.")) return;
    try {
        await api(`/api/admin/students/${encodeURIComponent(studentId)}/release-session`, { method: "POST" });
        alert("Student login released.");
    } catch (err) {
        alert(err.message);
    }
}

async function toggleStudent(studentId, isActive) {
    if (!confirm(isActive ? "Enable this student account?" : "Disable this student account?")) return;

    try {
        await api(`/api/admin/students/${studentId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ is_active: isActive })
        });
        await loadStudents();
    } catch (err) {
        alert(err.message);
    }
}

async function deleteStudent(studentId) {
    if (!confirm("Delete this student account and related dashboard data?")) return;

    try {
        await api(`/api/admin/students/${studentId}`, { method: "DELETE" });
        await loadStudents();
        await loadLoginLogs();
        await loadAlerts();
        await loadCompletions();
    } catch (err) {
        alert(err.message);
    }
}

async function loadSampleLeads() {
    const data = await api("/api/admin/sample-leads");
    document.getElementById("sampleLeadCount").innerText = data.leads.length;
    document.getElementById("sampleLeads").innerHTML = data.leads.map((lead) => `
        <div class="row">
            <div class="row-top">
                <strong>${escapeHtml(lead.name || "Exam Student")}</strong>
                <button class="mini-danger" onclick="deleteSampleLead(decodeURIComponent('${safeId(lead.id)}'))">Delete</button>
            </div>
            <div class="muted">Email: ${escapeHtml(lead.email || "-")} | Mobile: ${escapeHtml(lead.phone || "-")}</div>
            <div class="muted">Exam: ${escapeHtml(lead.exam_type || "-")} | Year: ${escapeHtml(lead.sample_year || "All")} | Mock: ${escapeHtml(lead.mock || "-")} | ${escapeHtml(formatDate(lead.created_at))}</div>
            <div class="muted">Access: ${lead.access_mode === "direct_2025" ? "2025 mock direct" : "Admin approval required"}${lead.exam_url ? ` | URL: ${escapeHtml(lead.exam_url)}` : ""}</div>
        </div>
    `).join("") || `<div class="muted">No exam student leads yet</div>`;
}

async function deleteSampleLead(id) {
    if (!confirm("Delete this exam student lead?")) return;
    await api(`/api/admin/sample-leads/${id}`, { method: "DELETE" });
    await loadSampleLeads();
}

async function clearSampleLeads() {
    if (!confirm("Delete all exam student leads?")) return;
    await api("/api/admin/sample-leads", { method: "DELETE" });
    await loadSampleLeads();
}

async function loadLoginLogs() {
    const data = await api("/api/admin/login-logs");
    document.getElementById("loginLogs").innerHTML = data.logs.map((log) => `
        <div class="row">
            <div class="row-top">
                <strong>${escapeHtml(log.name || "Unknown user")}</strong>
                <button class="mini-danger" onclick="deleteLoginLog(decodeURIComponent('${safeId(log.id)}'))">Delete</button>
            </div>
            <div class="muted">${escapeHtml(log.email || "-")} | IP: ${escapeHtml(log.ip_address || "-")} | ${escapeHtml(formatDate(log.login_time))}</div>
        </div>
    `).join("") || `<div class="muted">No login logs yet</div>`;
}

let alertLoadVersion = 0;
async function loadAlerts() {
    const version = ++alertLoadVersion;
    const data = await api("/api/admin/cheating-alerts");
    if (version !== alertLoadVersion) return;
    document.getElementById("alertCount").innerText = data.alerts.length;
    document.getElementById("alerts").innerHTML = data.alerts.map(renderAlert).join("") || `<div class="muted">No alerts yet</div>`;
}

async function loadCompletions() {
    const data = await api("/api/admin/exam-completions");
    document.getElementById("examCompletions").innerHTML = data.completions.map((item) => {
        const d = item.details || {};
        return `
            <div class="row">
                <div class="row-top">
                    <strong>${escapeHtml(d.exam_title || item.exam_title || "Exam")}</strong>
                    <button class="mini-danger" onclick="deleteCompletion(decodeURIComponent('${safeId(item.id)}'))">Delete</button>
                </div>
                <div class="muted">User: ${escapeHtml(item.name || item.email || "Guest")} | Email: ${escapeHtml(item.email || "-")} | Mobile: ${escapeHtml(item.phone || d.student?.phone || "-")}</div>
                <div class="muted">Score: ${escapeHtml(d.score ?? "-")} / ${escapeHtml(d.total ?? "-")} | Percentage: ${escapeHtml(d.percentage ?? "-")}% | Rank: ${escapeHtml(d.rank ?? "-")} of ${escapeHtml(d.participants ?? "-")} | Risk: ${escapeHtml(d.risk ?? 0)}/100 | Answered: ${escapeHtml(d.answered ?? 0)} | ${escapeHtml(formatDate(item.created_at))}</div>
                <div class="muted">Risk Types: No Face ${escapeHtml(d.riskTypes?.noFace || 0)}, Multiple Faces ${escapeHtml(d.riskTypes?.multiFace || 0)}, Tab ${escapeHtml(d.riskTypes?.tab || 0)}, Action ${escapeHtml(d.riskTypes?.action || 0)}</div>
                <div class="muted">Response Mail: ${formatMailStatus(d.responseSheetMail)}</div>
                ${d.whatsappAdminUrl ? `<div class="muted"><a href="${escapeAttribute(safeExternalUrl(d.whatsappAdminUrl))}" target="_blank" rel="noopener">Open Admin WhatsApp Result</a></div>` : ""}
            </div>
        `;
    }).join("") || `<div class="muted">No completed exams yet</div>`;
}

function renderAlert(alert) {
    const details = alert.details || {};
    const activities = Array.isArray(details.proctorActivities)
        ? details.proctorActivities
        : details.activity
            ? [details.activity]
            : [];
    const activityRows = activities.length ? `
        <div class="muted">Activities:</div>
        ${activities.map((activity) => `
            <div class="muted">- ${escapeHtml(activity.label || activity.type || "Activity")} | Marks +${escapeHtml(activity.marks ?? details.risk ?? 0)} | Total ${escapeHtml(activity.total ?? details.total ?? 0)}/100</div>
        `).join("")}
    ` : "";
    return `
        <div class="row">
            <div class="row-top">
                <strong>${escapeHtml(details.message || alert.event_type || "Alert")}</strong>
                ${alert.id ? `<button class="mini-danger" onclick="deleteAlert(decodeURIComponent('${safeId(alert.id)}'))">Delete</button>` : ""}
            </div>
            <div class="muted">Exam: ${escapeHtml(details.exam_title || alert.exam_title || "-")} | User: ${escapeHtml(alert.name || alert.email || details.student?.name || "Guest")} | Risk +${escapeHtml(details.risk || 0)}, Total ${escapeHtml(details.total || details.risk || 0)}/100 | ${escapeHtml(formatDate(alert.created_at))}</div>
            ${activityRows}
        </div>
    `;
}

async function deleteLoginLog(id) {
    if (!confirm("Delete this login log?")) return;
    await api(`/api/admin/login-logs/${id}`, { method: "DELETE" });
    loadLoginLogs();
}

async function clearLoginLogs() {
    if (!confirm("Delete all login logs?")) return;
    await api("/api/admin/login-logs", { method: "DELETE" });
    loadLoginLogs();
}

async function deleteAlert(id) {
    if (!confirm("Delete this alert/risk log?")) return;
    await api(`/api/admin/cheating-alerts/${id}`, { method: "DELETE" });
    await loadAlerts();
}

async function clearAlerts() {
    if (!confirm("Delete all cheating alerts and risk logs?")) return;
    await api("/api/admin/cheating-alerts", { method: "DELETE" });
    await loadAlerts();
}

async function deleteCompletion(id) {
    if (!confirm("Delete this exam completion and related risk data?")) return;
    await api(`/api/admin/exam-completions/${id}`, { method: "DELETE" });
    await loadCompletions();
    await loadAlerts();
}

async function clearCompletions() {
    if (!confirm("Delete all completed exam data and risk logs?")) return;
    await api("/api/admin/exam-completions", { method: "DELETE" });
    await loadCompletions();
    await loadAlerts();
}

async function clearDashboardData() {
    if (!confirm("Delete all dashboard logs, alerts, risk data and exam completion records?")) return;
    await api("/api/admin/dashboard-data", { method: "DELETE" });
    await loadLoginLogs();
    await loadAlerts();
    await loadCompletions();
}

async function sendTestResponseMail() {
    try {
        const data = await api("/api/admin/test-response-mail", { method: "POST" });
        alert(`Test mail sent to: ${(data.mailTo || []).join(", ") || "admin email"}`);
    } catch (err) {
        alert(`Test mail failed: ${err.message}`);
    }
}

let alertRefreshTimer;
function refreshLiveAlerts() {
    if (alertRefreshTimer) return;
    alertRefreshTimer = setTimeout(() => {
        alertRefreshTimer = undefined;
        loadAlerts().catch((error) => console.error("Could not refresh live exam alerts:", error));
    }, 250);
}

socket.on("connect", refreshLiveAlerts);
socket.on("cheating-alert", refreshLiveAlerts);

function logout() {
    localStorage.removeItem("adminToken");
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    window.location.replace("/");
}

function formatDate(value) {
    if (!value) return "-";
    return new Date(value).toLocaleString();
}

function formatMailStatus(mail = {}) {
    if (mail.sent) {
        return `Sent to ${(mail.to || []).map(escapeHtml).join(", ") || "admin"}`;
    }

    return `Not sent${mail.error ? ` - ${escapeHtml(mail.error)}` : ""}`;
}

function escapeHtml(value) {
    return String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}

// Encode untrusted identifiers before embedding them in inline handlers and DOM IDs.
function safeId(value) {
    return encodeURIComponent(String(value ?? "")).replaceAll("'", "%27");
}

// Reject javascript:, data:, and non-HTTPS links in API-provided URLs.
function safeExternalUrl(value) {
    try {
        const url = new URL(String(value));
        return url.protocol === "https:" ? url.href : "about:blank";
    } catch {
        return "about:blank";
    }
}

function escapeAttribute(value) {
    return escapeHtml(value).replaceAll("`", "&#096;");
}

async function init() {
    if (!(await requireAdmin())) return;await loadSection(loadExams, "Exams");
    await loadSection(loadDatabaseSummary, "Database summary");
    await loadSection(loadStudents, "Students");
    await loadSection(loadSampleLeads, "Exam student leads");
    await loadSection(loadLoginLogs, "Login logs");
    await loadSection(loadAlerts, "Cheating alerts");
    await loadSection(loadCompletions, "Exam completions");
}
const examFormatSelect = document.getElementById("newExamFormat");
const jeeConfigPanel = document.getElementById("jeeExamConfig");
const jeeBArchConfigPanel = document.getElementById("jeeBArchConfig");
const jeeBPlanningConfigPanel = document.getElementById("jeeBPlanningConfig");
const jeeBArchFormat = "jee main barch";
const jeeBPlanningFormat = "jee main bplanning";
const jeeCombinedConfigPanel = document.getElementById("jeeCombinedConfig");
const jeeCombinedFormat = "jee main combined";
const jeePaperFormats = new Set(["jee main", jeeBArchFormat, jeeBPlanningFormat, jeeCombinedFormat]);

const examSubjectField = document.getElementById("subject");
const examDurationField = document.getElementById("duration");
const examMarksField = document.getElementById("total_marks");

let standardExamValues = null;

function updateExamFormatConfiguration() {
    const format = examFormatSelect.value;
    const isBArch = format === jeeBArchFormat;
    const isBPlanning = format === jeeBPlanningFormat;
    const isCombined = format === jeeCombinedFormat;
    const isJee = jeePaperFormats.has(format);
    const isGate2024 = format === "gate da 2024";
    const isGate2025 = format === "gate da 2025";
    const isGateCS2 = format === "gate cs 2026 set 2";
    const isGateCS2025 = format === "gate cs 2025 set 1";
    const isGateCS2025Set2 = format === "gate cs 2025 set 2";
    const isGateCS2024 = format === "gate cs 2024 set 1";
    const isGateCS2024Set2 = format === "gate cs 2024 set 2";
    const isGateCS2023 = format === "gate cs 2023";
    const isGateCS2022 = format === "gate cs 2022";
    const isGateCS2021 = format === "gate cs 2021";
    const isGateCS = isGateCS2021 || isGateCS2022 || isGateCS2023 || isGateCS2024Set2 || isGateCS2024 || isGateCS2025Set2 || isGateCS2025 || isGateCS2 || format === "gate cs 2026 set 1";
    const isGate = isGateCS || isGate2024 || isGate2025 || format === "gate da 2026" || format === "gate da full length";

    if (isJee || isGate) {
        if (!standardExamValues) {
            standardExamValues = {
                subject: examSubjectField.value,
                duration: examDurationField.value,
                marks: examMarksField.value
            };
        }

        examSubjectField.value = isGateCS ? "GATE CS" : isGate ? "GATE DA" : "JEE Main";
        examDurationField.value = isCombined ? "210" : "180";
        examMarksField.value = isGate ? "100" : isBPlanning || isCombined ? "400" : "300";

        examSubjectField.readOnly = true;
        examDurationField.readOnly = true;
        examMarksField.readOnly = true;

        examMarksField.placeholder = isBArch || isCombined ? "Online Maximum Marks" : "Maximum Marks";

    } else {
        if (standardExamValues) {
            examSubjectField.value = standardExamValues.subject;
            examDurationField.value = standardExamValues.duration;
            examMarksField.value = standardExamValues.marks;
            standardExamValues = null;
        }

        examSubjectField.readOnly = false;
        examDurationField.readOnly = false;
        examMarksField.readOnly = false;

        examMarksField.placeholder = "Questions / Total Marks";
    }

    jeeConfigPanel.hidden = format !== "jee main";
    jeeBPlanningConfigPanel.hidden = !isBPlanning;
    jeeCombinedConfigPanel.hidden = !isCombined;
    document.getElementById("gateDAConfig").hidden = !isGate;
    if (isGate) {
        document.getElementById("gateDAFormatHeading").textContent = isGateCS2021 ? "GATE CS 2021" : isGateCS2022 ? "GATE CS 2022" : isGateCS2023 ? "GATE CS 2023" : isGateCS2024Set2 ? "GATE CS 2024 - Set 2" : isGateCS2024 ? "GATE CS 2024 - Set 1" : isGateCS2025Set2 ? "GATE CS 2025 - Set 2" : isGateCS2025 ? "GATE CS 2025 - Set 1" : isGateCS2 ? "GATE CS 2026 - Set 2" : isGateCS ? "GATE CS 2026 - Set 1" : format.toUpperCase();
        document.getElementById("gateDAQuestionCounts").textContent = isGateCS2021 ? "34 MCQ \u00b7 13 MSQ \u00b7 18 NAT" : isGateCS2022 ? "32 MCQ \u00b7 15 MSQ \u00b7 18 NAT" : isGateCS2023 ? "34 MCQ · 15 MSQ · 16 NAT" : isGateCS2024Set2 ? "32 MCQ · 18 MSQ · 15 NAT" : isGateCS2024 ? "29 MCQ · 20 MSQ · 16 NAT" : isGateCS2025Set2 ? "32 MCQ · 18 MSQ · 15 NAT" : isGateCS2025 ? "30 MCQ · 13 MSQ · 22 NAT" : isGateCS2 ? "35 MCQ · 11 MSQ · 19 NAT" : isGateCS ? "28 MCQ · 24 MSQ · 13 NAT" : isGate2024 ? "37 MCQ · 12 MSQ · 16 NAT" : isGate2025
            ? "35 MCQ · 18 MSQ · 12 NAT" : "33 MCQ · 14 MSQ · 18 NAT";
    }
    jeeBArchConfigPanel.hidden = !isBArch;
}

examFormatSelect.addEventListener(
    "change",
    updateExamFormatConfiguration
);

updateExamFormatConfiguration();
init();
