import { ENGINES, loadSettings, saveSettings } from "./settings.js";

const $ = (id) => document.getElementById(id);
const engineIds = Object.keys(ENGINES);

function showEngine(engine) {
  document.querySelectorAll(".engine").forEach((f) => {
    f.classList.toggle("shown", f.dataset.engine === engine);
  });
}

async function init() {
  const s = await loadSettings();
  $("engine").value = s.engine;
  $("targetLang").value = s.targetLang;
  for (const id of engineIds) {
    $(`key-${id}`).value = s.keys[id];
    $(`model-${id}`).value = s.models[id];
  }
  showEngine(s.engine);
}

$("engine").addEventListener("change", (e) => showEngine(e.target.value));

$("save").addEventListener("click", async () => {
  const settings = {
    engine: $("engine").value,
    targetLang: $("targetLang").value.trim() || "Simplified Chinese",
    keys: {},
    models: {},
  };
  for (const id of engineIds) {
    settings.keys[id] = $(`key-${id}`).value.trim();
    settings.models[id] = $(`model-${id}`).value.trim() || ENGINES[id].defaultModel;
  }
  await saveSettings(settings);
  $("status").textContent = "已保存";
  setTimeout(() => ($("status").textContent = ""), 1500);
});

init();
