import firebase from "firebase/compat/app";
import "firebase/compat/auth";
import "firebase/compat/firestore";
import "firebase/compat/analytics";
import firebaseConfig from "./firebase-config.js";

(() => {
  "use strict";

  const config = firebaseConfig;
  const state = {
    db: null,
    auth: null,
    user: null,
    isAdmin: false,
    adminUnsubscribe: null,
    categories: [],
    videos: [],
    selectedCategory: null,
    categoryUnsubscribe: null,
    videoUnsubscribe: null,
    dialogSubmit: null,
    toastTimer: null
  };
  let deferredInstallPrompt = null;

  const elements = {
    pageShell: document.getElementById("page-shell"),
    authGate: document.getElementById("auth-gate"),
    gateError: document.getElementById("gate-error"),
    gateSignIn: document.getElementById("gate-sign-in"),
    installButton: document.getElementById("install-button"),
    gateInstall: document.getElementById("gate-install"),
    installDialog: document.getElementById("install-dialog"),
    installInstructions: document.getElementById("install-instructions"),
    categoryGrid: document.getElementById("category-grid"),
    search: document.getElementById("search-input"),
    signIn: document.getElementById("sign-in-button"),
    userChip: document.getElementById("user-chip"),
    userName: document.getElementById("user-name"),
    userAvatar: document.getElementById("user-avatar"),
    addSection: document.getElementById("add-section-button"),
    addSectionBanner: document.getElementById("add-section-banner"),
    adminBanner: document.getElementById("admin-banner"),
    status: document.getElementById("status-message"),
    dialog: document.getElementById("app-dialog"),
    dialogForm: document.getElementById("dialog-form"),
    dialogTitle: document.getElementById("dialog-title"),
    dialogDescription: document.getElementById("dialog-description"),
    dialogFields: document.getElementById("dialog-fields"),
    dialogActions: document.getElementById("dialog-actions"),
    formError: document.getElementById("form-error"),
    videoDialog: document.getElementById("video-dialog"),
    videoPlayer: document.getElementById("video-player"),
    videoTitle: document.getElementById("video-title"),
    videoDescription: document.getElementById("video-description"),
    toast: document.getElementById("toast")
  };

  const normalize = (value) => String(value || "").trim().toLocaleLowerCase("ar");
  const configIsReady = () => {
    const firebase = config.firebase || {};
    return Boolean(firebase.apiKey && firebase.authDomain && firebase.projectId && firebase.appId);
  };
  const githubIsReady = () => {
    const github = config.github || {};
    return Boolean(github.owner && github.repo && github.folder);
  };
  const orderByCreated = (items) => items.slice().sort((a, b) => {
    const first = a.createdAt && typeof a.createdAt.toMillis === "function" ? a.createdAt.toMillis() : 0;
    const second = b.createdAt && typeof b.createdAt.toMillis === "function" ? b.createdAt.toMillis() : 0;
    return first - second;
  });

  function setStatus(message, isError) {
    elements.status.textContent = message;
    elements.status.classList.toggle("error", Boolean(isError));
    elements.status.classList.remove("hidden");
  }

  function showToast(message) {
    elements.toast.textContent = message;
    elements.toast.classList.remove("hidden");
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(() => elements.toast.classList.add("hidden"), 3500);
  }

  function showGateError(message) {
    elements.gateError.textContent = message;
    elements.gateError.classList.remove("hidden");
  }

  function requireAuthentication(required) {
    elements.authGate.classList.toggle("hidden", !required);
    elements.pageShell.inert = required;
    elements.pageShell.setAttribute("aria-hidden", String(required));
  }

  function showFormError(message) {
    elements.formError.textContent = message;
    elements.formError.classList.remove("hidden");
  }

  function makeField({ label, name, type = "text", value = "", placeholder = "", required = false, hint = "", options = [] }) {
    const wrapper = document.createElement("label");
    wrapper.className = "field";
    const title = document.createElement("span");
    title.textContent = label;
    wrapper.appendChild(title);
    let input;
    if (type === "textarea") {
      input = document.createElement("textarea");
      input.value = value;
      input.placeholder = placeholder;
    } else if (type === "select") {
      input = document.createElement("select");
      options.forEach((option) => {
        const item = document.createElement("option");
        item.value = option.value;
        item.textContent = option.label;
        input.appendChild(item);
      });
      input.value = value;
    } else {
      input = document.createElement("input");
      input.type = type;
      input.value = value;
      input.placeholder = placeholder;
    }
    input.name = name;
    input.required = required;
    wrapper.appendChild(input);
    if (hint) {
      const help = document.createElement("span");
      help.className = "field-hint";
      help.textContent = hint;
      wrapper.appendChild(help);
    }
    return wrapper;
  }

  function openForm({ title, description = "", fields = [], submitLabel = "حفظ", onSubmit, cancelLabel = "إلغاء" }) {
    state.dialogSubmit = onSubmit;
    elements.dialogTitle.textContent = title;
    elements.dialogDescription.textContent = description;
    elements.dialogFields.replaceChildren(...fields);
    elements.formError.textContent = "";
    elements.formError.classList.add("hidden");
    elements.dialogActions.replaceChildren();
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "button button-outline";
    cancel.textContent = cancelLabel;
    cancel.addEventListener("click", closeDialog);
    const submit = document.createElement("button");
    submit.type = "submit";
    submit.className = "button button-gold";
    submit.textContent = submitLabel;
    elements.dialogActions.append(cancel, submit);
    if (!elements.dialog.open) elements.dialog.showModal();
  }

  function closeDialog() {
    if (elements.dialog.open) elements.dialog.close();
    state.dialogSubmit = null;
  }

  function showEmptyState(title, message, actionLabel, action) {
    const box = document.createElement("div");
    box.className = "empty-state";
    const icon = document.createElement("span");
    icon.className = "empty-icon";
    icon.textContent = "✦";
    const heading = document.createElement("b");
    heading.textContent = title;
    const copy = document.createElement("span");
    copy.textContent = message;
    box.append(icon, heading, copy);
    if (actionLabel && action) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button button-gold";
      button.textContent = actionLabel;
      button.addEventListener("click", action);
      box.appendChild(button);
    }
    elements.categoryGrid.replaceChildren(box);
  }

  function renderCategories() {
    const query = normalize(elements.search.value);
    const categories = orderByCreated(state.categories).filter((category) => (
      !query || normalize(category.title).includes(query) || normalize(category.description).includes(query)
    ));
    if (!categories.length) {
      if (query) {
        showEmptyState("لم نعثر على حكاية", "جرّب البحث بكلمات مختلفة.", "", null);
      } else if (state.isAdmin) {
        showEmptyState("المكتبة بانتظار حكايتها الأولى", "أنشئ قسماً جديداً وابدأ بإضافة الفيديوهات من مجلد GitHub.", "＋ إضافة أول قسم", openCategoryForm);
      } else {
        showEmptyState("المكتبة تتهيأ", "ستظهر الأقسام هنا فور إضافتها من المشرف.", "", null);
      }
      return;
    }

    const cards = categories.map((category, index) => {
      const card = document.createElement("article");
      card.className = "category-card";
      const cover = document.createElement("div");
      cover.className = "category-cover";
      const image = document.createElement("img");
      image.src = category.coverUrl || "photo%202.jpeg";
      image.alt = "";
      image.loading = "lazy";
      image.onerror = () => { image.hidden = true; };
      const symbol = document.createElement("span");
      symbol.className = "cover-symbol";
      symbol.textContent = String(index + 1).padStart(2, "0");
      const number = document.createElement("span");
      number.className = "cover-index";
      number.textContent = "حكايات الغموض";
      cover.append(image, symbol, number);

      const body = document.createElement("div");
      body.className = "category-card-body";
      const top = document.createElement("div");
      top.className = "category-card-top";
      const heading = document.createElement("h3");
      heading.className = "category-title";
      heading.textContent = category.title || "قسم بلا عنوان";
      top.appendChild(heading);
      if (state.isAdmin) {
        const actions = document.createElement("div");
        actions.className = "category-admin-actions";
        const edit = createTinyAction("تعديل القسم", "✎", () => openCategoryForm(category));
        const remove = createTinyAction("حذف القسم", "×", () => deleteCategory(category));
        remove.classList.add("danger");
        actions.append(edit, remove);
        top.appendChild(actions);
      }
      const description = document.createElement("p");
      description.className = "category-description";
      description.textContent = category.description || "حكايات غامضة تنتظرك.";
      const footer = document.createElement("div");
      footer.className = "category-footer";
      const count = document.createElement("span");
      count.className = "video-count";
      const total = state.videos.filter((video) => video.categoryId === category.id).length;
      count.textContent = `${total} ${total === 1 ? "حكاية" : "حكايات"}`;
      const open = document.createElement("button");
      open.type = "button";
      open.className = "category-open";
      open.textContent = "اكتشف القسم ←";
      open.addEventListener("click", () => openCategory(category));
      footer.append(count, open);
      body.append(top, description, footer);
      card.append(cover, body);
      return card;
    });
    elements.categoryGrid.replaceChildren(...cards);
  }

  function createTinyAction(label, text, handler) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tiny-action";
    button.setAttribute("aria-label", label);
    button.title = label;
    button.textContent = text;
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      handler();
    });
    return button;
  }

  function openCategoryForm(category) {
    if (!state.isAdmin) return;
    const fields = [
      makeField({ label: "اسم القسم", name: "title", value: category ? category.title : "", placeholder: "مثال: حلقات الموت", required: true }),
      makeField({ label: "وصف القسم", name: "description", type: "textarea", value: category ? category.description : "", placeholder: "اكتب نبذة قصيرة عن هذا العالم…" })
    ];
    openForm({
      title: category ? "تعديل القسم" : "إضافة قسم جديد",
      description: category ? "حدّث الاسم أو الوصف في أي وقت." : "افتح باباً جديداً لحكاياتك.",
      fields,
      submitLabel: category ? "حفظ التعديلات" : "إنشاء القسم",
      onSubmit: async (formData) => {
        const title = String(formData.get("title") || "").trim();
        const description = String(formData.get("description") || "").trim();
        if (!title) throw new Error("اكتب اسم القسم أولاً.");
        const data = { title, description, updatedAt: firebase.firestore.FieldValue.serverTimestamp() };
        if (category) {
          await state.db.collection("categories").doc(category.id).update(data);
          showToast("تم تحديث القسم.");
        } else {
          data.createdAt = firebase.firestore.FieldValue.serverTimestamp();
          await state.db.collection("categories").add(data);
          showToast("تم إنشاء القسم.");
        }
        closeDialog();
      }
    });
  }

  async function deleteCategory(category) {
    if (!state.isAdmin || !window.confirm(`هل تريد حذف قسم «${category.title}» وكل الحكايات الموجودة بداخله؟`)) return;
    try {
      const snapshot = await state.db.collection("videos").where("categoryId", "==", category.id).get();
      const docs = snapshot.docs;
      for (let index = 0; index < docs.length; index += 450) {
        const batch = state.db.batch();
        docs.slice(index, index + 450).forEach((doc) => batch.delete(doc.ref));
        await batch.commit();
      }
      await state.db.collection("categories").doc(category.id).delete();
      showToast("تم حذف القسم وحكاياته.");
    } catch (error) {
      console.error("Could not delete category:", error);
      showToast("تعذّر حذف القسم. تحقّق من الاتصال والصلاحيات.");
    }
  }

  function openCategory(category) {
    state.selectedCategory = category;
    const videos = orderByCreated(state.videos.filter((video) => video.categoryId === category.id));
    const list = document.createElement("div");
    list.className = "section-video-list";
    if (!videos.length) {
      const empty = document.createElement("div");
      empty.className = "video-empty";
      empty.textContent = state.isAdmin ? "لا توجد حكايات بعد. أضف أول فيديو إلى هذا القسم." : "لا توجد حكايات في هذا القسم حالياً.";
      list.appendChild(empty);
    } else {
      videos.forEach((video) => list.appendChild(createVideoRow(video)));
    }
    const fields = [list];
    if (state.isAdmin) {
      const add = document.createElement("button");
      add.type = "button";
      add.className = "button button-gold";
      add.textContent = "＋ إضافة حكاية";
      add.addEventListener("click", () => openVideoForm(category));
      fields.push(add);
    }
    openForm({
      title: category.title || "حكايات القسم",
      description: category.description || "اختر حكاية لمشاهدتها.",
      fields,
      submitLabel: "تم",
      cancelLabel: "إغلاق",
      onSubmit: async () => closeDialog()
    });
    elements.dialogActions.querySelector('button[type="submit"]').addEventListener("click", (event) => {
      event.preventDefault();
      closeDialog();
    });
  }

  function createVideoRow(video) {
    const row = document.createElement("div");
    row.className = "video-row";
    const thumb = document.createElement("span");
    thumb.className = "video-thumb";
    thumb.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
    const copy = document.createElement("div");
    copy.className = "video-row-copy";
    const name = document.createElement("b");
    name.textContent = video.title || video.fileName || "حكاية جديدة";
    const file = document.createElement("span");
    file.textContent = video.fileName || "فيديو";
    copy.append(name, file);
    const actions = document.createElement("div");
    actions.className = "video-row-actions";
    const play = createTinyAction("مشاهدة الحكاية", "▶", () => playVideo(video));
    actions.appendChild(play);
    if (state.isAdmin) {
      actions.appendChild(createTinyAction("تعديل الحكاية", "✎", () => openVideoForm(state.selectedCategory, video)));
      const remove = createTinyAction("حذف الحكاية", "×", () => deleteVideo(video));
      remove.classList.add("danger");
      actions.appendChild(remove);
    }
    row.append(thumb, copy, actions);
    row.addEventListener("dblclick", () => playVideo(video));
    return row;
  }

  function playVideo(video) {
    if (!video.url) {
      showToast("رابط الفيديو غير متوفر.");
      return;
    }
    elements.videoTitle.textContent = video.title || video.fileName || "حكاية من عالم الغموض";
    elements.videoDescription.textContent = video.description || "";
    elements.videoPlayer.src = video.url;
    elements.videoDialog.showModal();
    elements.videoPlayer.play().catch(() => {});
  }

  async function loadGithubVideos() {
    if (!githubIsReady()) throw new Error("أكمل إعداد بيانات GitHub في firebase-config.js أولاً.");
    const github = config.github;
    const repository = `https://api.github.com/repos/${encodeURIComponent(github.owner)}/${encodeURIComponent(github.repo)}`;
    const headers = { Accept: "application/vnd.github+json" };
    const branch = encodeURIComponent(github.branch || "main");
    const commitResponse = await fetch(`${repository}/commits/${branch}`, { headers });
    if (!commitResponse.ok) {
      if (commitResponse.status === 404) throw new Error("لم أجد المستودع أو الفرع. تحقّق من بيانات GitHub وأن المستودع عام.");
      if (commitResponse.status === 403) throw new Error("تجاوز المستودع حدّ طلبات GitHub المؤقت. حاول لاحقاً.");
      throw new Error(`تعذّر قراءة فرع GitHub (HTTP ${commitResponse.status}).`);
    }
    const commit = await commitResponse.json();
    const treeSha = commit.commit && commit.commit.tree && commit.commit.tree.sha;
    if (!treeSha) throw new Error("لم أتمكن من قراءة شجرة ملفات فرع GitHub.");
    const treeResponse = await fetch(`${repository}/git/trees/${encodeURIComponent(treeSha)}?recursive=1`, { headers });
    if (!treeResponse.ok) {
      if (treeResponse.status === 403) throw new Error("تجاوز المستودع حدّ طلبات GitHub المؤقت. حاول لاحقاً.");
      throw new Error(`تعذّر تحميل شجرة ملفات GitHub (HTTP ${treeResponse.status}).`);
    }
    const tree = await treeResponse.json();
    if (tree.truncated) throw new Error("المستودع كبير جداً لقائمة GitHub العامة. استخدم مستودعاً مخصصاً للفيديوهات.");
    const prefix = `${String(github.folder).replace(/^\/+|\/+$/g, "")}/`;
    const entries = Array.isArray(tree.tree) ? tree.tree : [];
    if (!entries.some((entry) => entry.path === prefix.slice(0, -1) || entry.path.startsWith(prefix))) {
      throw new Error("لم أجد مجلد الفيديوهات. تحقّق من مساره في إعدادات GitHub.");
    }
    const extensions = /\.(mp4|webm|ogg|mov|m4v)$/i;
    return entries.filter((entry) => entry.type === "blob" && entry.path.startsWith(prefix) && extensions.test(entry.path)).map((entry) => {
      const path = entry.path.split("/").map(encodeURIComponent).join("/");
      return { fileName: entry.path.split("/").pop(), url: `https://raw.githubusercontent.com/${encodeURIComponent(github.owner)}/${encodeURIComponent(github.repo)}/${branch}/${path}` };
    });
  }

  async function openVideoForm(category, video) {
    if (!state.isAdmin || !category) return;
    let fileField = null;
    let files = [];
    if (!video) {
      elements.dialogTitle.textContent = "إضافة حكاية";
      elements.dialogDescription.textContent = `اختر فيديو من مجلد «${config.github && config.github.folder || "فيديوهاتي"}» في GitHub.`;
      elements.dialogFields.replaceChildren();
      elements.dialogActions.replaceChildren();
      elements.formError.textContent = "";
      elements.formError.classList.add("hidden");
      const loading = document.createElement("div");
      loading.className = "loading-state";
      loading.innerHTML = '<span class="spinner"></span><span>نبحث في مجلد الفيديوهات…</span>';
      elements.dialogFields.appendChild(loading);
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "button button-outline";
      cancel.textContent = "إغلاق";
      cancel.addEventListener("click", closeDialog);
      elements.dialogActions.appendChild(cancel);
      if (!elements.dialog.open) elements.dialog.showModal();
      try {
        files = await loadGithubVideos();
      } catch (error) {
        elements.dialogFields.replaceChildren(makeField({
          label: "تعذّر تحميل الملفات", name: "github-error", type: "textarea",
          value: error.message, hint: "تحقّق من إعداد المستودع العام واسم مجلد الفيديوهات."
        }));
        elements.dialogFields.querySelector("textarea").readOnly = true;
        return;
      }
      if (!files.length) {
        elements.dialogFields.replaceChildren(makeField({
          label: "لا توجد ملفات فيديو", name: "github-empty", type: "textarea",
          value: "أضف ملفات mp4 أو webm أو ogg أو mov أو m4v إلى مجلد GitHub، ثم أعد المحاولة."
        }));
        elements.dialogFields.querySelector("textarea").readOnly = true;
        return;
      }
      const options = files.map((file, index) => ({ value: String(index), label: file.fileName }));
      fileField = makeField({ label: "ملف الفيديو", name: "fileIndex", type: "select", options, required: true });
    }

    const fields = [];
    if (!video) fields.push(fileField);
    fields.push(
      makeField({ label: "عنوان الحكاية", name: "title", value: video ? video.title : "", placeholder: "مثال: الحلقة الأولى — البداية", required: true }),
      makeField({ label: "الوصف", name: "description", type: "textarea", value: video ? video.description : "", placeholder: "أضف وصفاً يظهر مع الحكاية…" })
    );
    openForm({
      title: video ? "تعديل الحكاية" : "إضافة حكاية",
      description: video ? "يمكنك تعديل العنوان والوصف في أي وقت." : "اختر ملفاً من GitHub وأضف تفاصيل الحكاية.",
      fields,
      submitLabel: video ? "حفظ التعديلات" : "إضافة إلى القسم",
      onSubmit: async (formData) => {
        const title = String(formData.get("title") || "").trim();
        const description = String(formData.get("description") || "").trim();
        if (!title) throw new Error("اكتب عنوان الحكاية أولاً.");
        const data = { title, description, updatedAt: firebase.firestore.FieldValue.serverTimestamp() };
        if (video) {
          await state.db.collection("videos").doc(video.id).update(data);
          showToast("تم تحديث الحكاية.");
        } else {
          const file = files[Number(formData.get("fileIndex"))];
          if (!file) throw new Error("اختر ملف فيديو من القائمة.");
          Object.assign(data, {
            categoryId: category.id,
            fileName: file.fileName,
            url: file.url,
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
          });
          await state.db.collection("videos").add(data);
          showToast("تمت إضافة الحكاية.");
        }
        closeDialog();
        if (state.selectedCategory) openCategory(state.selectedCategory);
      }
    });
  }

  async function deleteVideo(video) {
    if (!state.isAdmin || !window.confirm(`هل تريد حذف «${video.title || video.fileName}» من المكتبة؟`)) return;
    try {
      await state.db.collection("videos").doc(video.id).delete();
      showToast("تم حذف الحكاية من المكتبة.");
      if (state.selectedCategory) openCategory(state.selectedCategory);
    } catch (error) {
      console.error("Could not delete video:", error);
      showToast("تعذّر حذف الحكاية. تحقّق من الاتصال والصلاحيات.");
    }
  }

  async function onAuthenticated(user) {
    state.user = user;
    elements.gateError.classList.add("hidden");
    try {
      state.adminUnsubscribe = state.db.collection("admins").doc(user.uid).onSnapshot((admin) => {
        state.isAdmin = admin.exists && admin.data().enabled === true;
        updateAdminUi();
      }, (error) => {
        console.error("Could not read admin access:", error);
        setStatus("تعذّر التحقق من صلاحيات المشرف. تحقّق من قواعد Firestore.", true);
      });
      const profileRef = state.db.collection("users").doc(user.uid);
      const profile = await profileRef.get();
      let fullName = profile.exists ? profile.data().fullName : "";
      if (!fullName) {
        const input = makeField({ label: "الاسم الثلاثي", name: "fullName", placeholder: "الاسم الأول، اسم الأب، اسم العائلة", required: true, hint: "اكتب ثلاثة أسماء مفصولة بمسافات." });
        openForm({
          title: "أهلاً بك في عالم الغموض",
          description: "بقي أن نتعرّف عليك. اكتب اسمك الثلاثي للمتابعة.",
          fields: [input],
          submitLabel: "متابعة",
          cancelLabel: "تسجيل الخروج",
          onSubmit: async (formData) => {
            const name = String(formData.get("fullName") || "").trim().replace(/\s+/g, " ");
            if (name.split(" ").length !== 3) throw new Error("من فضلك أدخل ثلاثة أسماء بالضبط.");
            await profileRef.set({
              fullName: name,
              nameParts: 3,
              updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            }, { merge: true });
            fullName = name;
            closeDialog();
            finishAuthentication(fullName);
          }
        });
        elements.dialogActions.querySelector('button[type="button"]').addEventListener("click", async () => {
          await state.auth.signOut();
          closeDialog();
        });
      } else {
        finishAuthentication(fullName);
      }
    } catch (error) {
      console.error("Could not load user profile:", error);
      showGateError("تعذّر تحميل ملف الحساب. تحقّق من قواعد Firestore ثم حاول مجدداً.");
    }
  }

  function finishAuthentication(fullName) {
    updateSignedInUi(fullName);
    requireAuthentication(false);
    startDataListeners();
  }

  function updateSignedInUi(fullName) {
    elements.signIn.classList.add("hidden");
    elements.userChip.classList.remove("hidden");
    elements.userName.textContent = fullName || state.user.displayName || "حسابي";
    elements.userAvatar.textContent = (fullName || state.user.displayName || "غ").trim().charAt(0);
  }

  function updateAdminUi() {
    elements.addSection.classList.toggle("hidden", !state.isAdmin);
    elements.adminBanner.classList.toggle("hidden", !state.isAdmin);
    renderCategories();
  }

  function stopDataListeners() {
    if (state.categoryUnsubscribe) state.categoryUnsubscribe();
    if (state.videoUnsubscribe) state.videoUnsubscribe();
    if (state.adminUnsubscribe) state.adminUnsubscribe();
    state.categoryUnsubscribe = null;
    state.videoUnsubscribe = null;
    state.adminUnsubscribe = null;
  }

  function startDataListeners() {
    if (!state.user || state.categoryUnsubscribe || state.videoUnsubscribe) return;
    state.categoryUnsubscribe = state.db.collection("categories").onSnapshot((snapshot) => {
      state.categories = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
      renderCategories();
    }, (error) => {
      console.error("Could not read categories:", error);
      setStatus("تعذّر تحميل الأقسام. تحقّق من تسجيل الدخول وقواعد Firestore.", true);
      showEmptyState("تعذّر فتح المكتبة", "تحقّق من إعداد Firebase وقواعد Firestore ثم أعد تحميل الصفحة.", "", null);
    });
    state.videoUnsubscribe = state.db.collection("videos").onSnapshot((snapshot) => {
      state.videos = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
      renderCategories();
    }, (error) => {
      console.error("Could not read videos:", error);
      setStatus("تعذّر تحميل الحكايات. تحقّق من قواعد Firestore.", true);
    });
  }

  function initializeFirebase() {
    if (!configIsReady()) {
      showGateError("إعداد Firebase غير مكتمل. راجع firebase-config.js.");
      return;
    }
    try {
      const app = firebase.apps.length ? firebase.app() : firebase.initializeApp(config.firebase);
      state.db = app.firestore();
      state.auth = app.auth();
      if (config.firebase.measurementId) {
        firebase.analytics.isSupported().then((supported) => {
          if (supported) app.analytics();
        }).catch((error) => {
          console.error("Firebase Analytics could not initialize:", error);
        });
      }
      state.auth.onAuthStateChanged((user) => {
        if (user) {
          onAuthenticated(user);
        } else {
          stopDataListeners();
          state.user = null;
          state.isAdmin = false;
          state.categories = [];
          state.videos = [];
          requireAuthentication(true);
          elements.signIn.classList.remove("hidden");
          elements.userChip.classList.add("hidden");
          elements.gateError.classList.add("hidden");
          updateAdminUi();
        }
      }, (error) => {
        console.error("Firebase authentication state error:", error);
        showGateError("تعذّر التحقق من تسجيل الدخول. أعد تحميل الصفحة وحاول مجدداً.");
      });
      state.auth.getRedirectResult().catch((error) => {
        console.error("Google redirect result failed:", error);
        const message = error.code === "auth/unauthorized-domain"
          ? "هذا النطاق غير مصرح به. أضفه في Firebase Authentication → Settings → Authorized domains."
          : error.code === "auth/operation-not-allowed"
            ? "فعّل Google من Authentication → Sign-in method في Firebase."
            : "تعذّر إكمال تسجيل الدخول بحساب Google. حاول مجدداً.";
        showGateError(message);
      });
    } catch (error) {
      console.error("Could not initialize Firebase:", error);
      showGateError("تعذّر تشغيل Firebase. راجع إعدادات التطبيق في firebase-config.js.");
    }
  }

  async function signInWithGoogle() {
    if (!state.auth) {
      showGateError("خدمة تسجيل الدخول غير متاحة حالياً. أعد تحميل الصفحة.");
      return;
    }
    elements.gateError.classList.add("hidden");
    elements.gateSignIn.disabled = true;
    elements.gateSignIn.lastChild.textContent = " جارٍ الانتقال إلى Google…";
    try {
      const provider = new firebase.auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      await state.auth.signInWithRedirect(provider);
    } catch (error) {
      console.error("Google sign-in failed:", error);
      const message = error.code === "auth/unauthorized-domain"
        ? "هذا عنوان الموقع فقط هو غير مصرح به. أضفه في Firebase Console → Authentication → Settings → Authorized domains."
        : error.code === "auth/operation-not-allowed"
          ? "فعّل Google من Authentication → Sign-in method في Firebase."
          : error.code === "auth/unauthorized-continue-uri"
            ? "عنوان الموقع غير مسموح به في إعدادات نطاقات Firebase Authentication."
            : "تعذّر بدء تسجيل الدخول بحساب Google. تحقّق من اتصال الإنترنت وإعداد Firebase ثم حاول مجدداً.";
      showGateError(message);
      elements.gateSignIn.disabled = false;
      elements.gateSignIn.lastChild.textContent = " المتابعة باستخدام Google";
    }
  }

  function isStandalone() {
    return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
  }

  async function installApp() {
    if (isStandalone()) {
      showToast("المنصة مثبتة بالفعل على هذا الجهاز.");
      return;
    }
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      if (choice.outcome === "accepted") showToast("بدأ تثبيت عالم الغموض.");
      return;
    }
    const userAgent = navigator.userAgent;
    const isAppleMobile = /iPhone|iPad|iPod/.test(userAgent);
    const isAndroid = /Android/.test(userAgent);
    const instructions = isAppleMobile
      ? "افتح هذه الصفحة في Safari، واضغط زر المشاركة، ثم اختر «إضافة إلى الشاشة الرئيسية»."
      : isAndroid
        ? "افتح قائمة المتصفح ⋮ واختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية»."
        : "من قائمة Chrome أو Edge اختر «تثبيت عالم الغموض» أو «حفظ ومشاركة» ثم «تثبيت الصفحة كتطبيق».";
    elements.installInstructions.textContent = instructions;
    if (!elements.installDialog.open) elements.installDialog.showModal();
  }

  function initializeInstallSupport() {
    elements.installButton.addEventListener("click", installApp);
    elements.gateInstall.addEventListener("click", installApp);
    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      deferredInstallPrompt = event;
    });
    window.addEventListener("appinstalled", () => showToast("تم تثبيت عالم الغموض."));
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register(`${import.meta.env.BASE_URL}service-worker.js`).catch((error) => {
        console.error("Service worker registration failed:", error);
      });
    }
    if (isStandalone()) {
      elements.installButton.classList.add("hidden");
      elements.gateInstall.classList.add("hidden");
    }
  }

  elements.search.addEventListener("input", renderCategories);
  elements.addSection.addEventListener("click", openCategoryForm);
  elements.addSectionBanner.addEventListener("click", openCategoryForm);
  elements.signIn.addEventListener("click", signInWithGoogle);
  elements.gateSignIn.addEventListener("click", signInWithGoogle);
  elements.userChip.addEventListener("click", async () => {
    if (!state.auth) return;
    try {
      await state.auth.signOut();
    } catch (error) {
      console.error("Sign-out failed:", error);
      showToast("تعذّر تسجيل الخروج. حاول مجدداً.");
    }
  });
  document.querySelector(".theme-toggle").addEventListener("click", () => {
    document.body.classList.toggle("light-theme");
    localStorage.setItem("mystery-theme", document.body.classList.contains("light-theme") ? "light" : "dark");
  });
  document.querySelector(".dialog-close").addEventListener("click", closeDialog);
  elements.dialog.addEventListener("click", (event) => {
    if (event.target === elements.dialog) closeDialog();
  });
  elements.dialogForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!state.dialogSubmit) return;
    const submitButton = elements.dialogActions.querySelector('button[type="submit"]');
    const formData = new FormData(elements.dialogForm);
    try {
      if (submitButton) {
        submitButton.disabled = true;
        submitButton.textContent = "جارٍ الحفظ…";
      }
      await state.dialogSubmit(formData);
    } catch (error) {
      console.error("Could not save form:", error);
      showFormError(error.message || "تعذّر الحفظ. تحقّق من الاتصال والصلاحيات.");
    } finally {
      if (submitButton && submitButton.isConnected) {
        submitButton.disabled = false;
        submitButton.textContent = "حفظ";
      }
    }
  });
  elements.videoDialog.querySelector(".video-close").addEventListener("click", () => elements.videoDialog.close());
  elements.videoDialog.addEventListener("close", () => {
    elements.videoPlayer.pause();
    elements.videoPlayer.removeAttribute("src");
    elements.videoPlayer.load();
  });
  elements.videoDialog.addEventListener("click", (event) => {
    if (event.target === elements.videoDialog) elements.videoDialog.close();
  });
  elements.installDialog.querySelector(".install-dialog-close").addEventListener("click", () => elements.installDialog.close());
  elements.installDialog.querySelector(".install-dialog-done").addEventListener("click", () => elements.installDialog.close());
  window.addEventListener("beforeunload", () => {
    stopDataListeners();
  });

  if (localStorage.getItem("mystery-theme") === "light") document.body.classList.add("light-theme");
  initializeInstallSupport();
  initializeFirebase();
})();
