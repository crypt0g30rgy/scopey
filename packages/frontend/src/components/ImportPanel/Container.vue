<script setup lang="ts">
import type {
  IntigritiProgramSummary,
  PluginConfig,
  ProgramProfile,
} from "backend";
import Button from "primevue/button";
import Card from "primevue/card";
import Checkbox from "primevue/checkbox";
import Column from "primevue/column";
import DataTable from "primevue/datatable";
import InputNumber from "primevue/inputnumber";
import InputText from "primevue/inputtext";
import Password from "primevue/password";
import Textarea from "primevue/textarea";
import { computed, ref, watch } from "vue";

import { useSDK } from "@/plugins/sdk";

const props = defineProps<{
  config: PluginConfig;
}>();

const emit = defineEmits<{
  profileImported: [profile: ProgramProfile];
  configUpdated: [config: PluginConfig];
}>();

const sdk = useSDK();

const activeTab = ref<"paste" | "intigriti" | "settings">("paste");

const tokenInput = ref(props.config.intigritiToken);
const usernameInput = ref(props.config.researcherUsername);
const monitorTrafficInput = ref(props.config.monitorTraffic);
const findingsViolationInput = ref(props.config.createFindingsOnViolation);
const autoSyncEnabledInput = ref(props.config.autoSyncEnabled);
const autoSyncIntervalInput = ref(props.config.autoSyncIntervalMinutes);

watch(
  () => props.config,
  (next) => {
    tokenInput.value = next.intigritiToken;
    usernameInput.value = next.researcherUsername;
    monitorTrafficInput.value = next.monitorTraffic;
    findingsViolationInput.value = next.createFindingsOnViolation;
    autoSyncEnabledInput.value = next.autoSyncEnabled;
    autoSyncIntervalInput.value = next.autoSyncIntervalMinutes;
  },
);

const manualName = ref("");
const manualRawInput = ref("");
const manualHeader = ref("");
const manualUserAgent = ref("");
const manualRps = ref<number | undefined>(undefined);
const manualIntigritiMe = ref(false);
const manualSafeHarbour = ref(false);
const isParsing = ref(false);

const sampleTemplate = `In Scope:
*.example.com
api.example.com
https://portal.example.com/v1/*

Out of Scope:
status.example.com
*.staging.example.com
blog.example.com

Testing Requirements:
Request Header: X-Intigriti-Username: {username}
User-Agent: Mozilla/5.0 (compatible; Intigriti-{username})
Max RPS: 15 requests per second
Please use your @intigriti.me email address when registering accounts.
Safe Harbour applies to all in-scope testing.`;

const loadSample = () => {
  manualName.value = "Example Corp Bug Bounty";
  manualRawInput.value = sampleTemplate;
};

const handleGenerateFromPaste = async () => {
  isParsing.value = true;
  const result = await sdk.backend.parseAndSaveManualScope({
    name: manualName.value,
    rawInput: manualRawInput.value,
    requestHeader:
      manualHeader.value.trim() !== "" ? manualHeader.value.trim() : undefined,
    userAgent:
      manualUserAgent.value.trim() !== ""
        ? manualUserAgent.value.trim()
        : undefined,
    automatedTooling: manualRps.value,
    intigritiMe: manualIntigritiMe.value ? true : undefined,
    safeHarbour: manualSafeHarbour.value ? true : undefined,
  });
  isParsing.value = false;

  if (result.kind === "Error") {
    sdk.window.showToast(result.error, { variant: "error" });
    return;
  }

  sdk.window.showToast(
    `Generated '${result.value.name}' (${String(result.value.allowlist.length)} in-scope, ${String(result.value.denylist.length)} out-of-scope)`,
    { variant: "success" },
  );
  emit("profileImported", result.value);
};

const programs = ref<IntigritiProgramSummary[]>([]);
const programSearch = ref("");
const directProgramId = ref("");
const isLoadingPrograms = ref(false);
const importingProgramId = ref<string | undefined>(undefined);

const filteredPrograms = computed(() => {
  const q = programSearch.value.trim().toLowerCase();
  if (q === "") {
    return programs.value;
  }
  return programs.value.filter(
    (p) =>
      p.name.toLowerCase().includes(q) ||
      p.handle.toLowerCase().includes(q) ||
      p.id.toLowerCase().includes(q) ||
      p.type.toLowerCase().includes(q),
  );
});

const handleSaveSettings = async () => {
  const result = await sdk.backend.saveConfig({
    ...props.config,
    intigritiToken: tokenInput.value.trim(),
    researcherUsername: usernameInput.value.trim(),
    monitorTraffic: monitorTrafficInput.value,
    createFindingsOnViolation: findingsViolationInput.value,
    autoSyncEnabled: autoSyncEnabledInput.value,
    autoSyncIntervalMinutes: autoSyncIntervalInput.value ?? 5,
  });

  if (result.kind === "Error") {
    sdk.window.showToast(result.error, { variant: "error" });
    return;
  }

  emit("configUpdated", result.value);
  sdk.window.showToast("Researcher settings saved", { variant: "success" });
};

const handleFetchPrograms = async () => {
  if (tokenInput.value.trim() !== props.config.intigritiToken) {
    await handleSaveSettings();
  }
  isLoadingPrograms.value = true;
  const result = await sdk.backend.listIntigritiPrograms(
    tokenInput.value.trim(),
  );
  isLoadingPrograms.value = false;

  if (result.kind === "Error") {
    sdk.window.showToast(result.error, { variant: "error" });
    return;
  }

  programs.value = result.value;
  sdk.window.showToast(
    `Loaded ${String(result.value.length)} Intigriti programs`,
    { variant: "success" },
  );
};

const handleImportIntigriti = async (idOrHandle: string) => {
  const cleanId = idOrHandle.trim();
  if (cleanId === "") {
    sdk.window.showToast("Enter a program ID or handle", {
      variant: "warning",
    });
    return;
  }

  importingProgramId.value = cleanId;
  const result = await sdk.backend.importIntigritiProgram(
    cleanId,
    tokenInput.value.trim(),
  );
  importingProgramId.value = undefined;

  if (result.kind === "Error") {
    sdk.window.showToast(result.error, { variant: "error" });
    return;
  }

  sdk.window.showToast(`Imported '${result.value.name}' from Intigriti API`, {
    variant: "success",
  });
  emit("profileImported", result.value);
};
</script>

<template>
  <Card
    class="h-full border border-surface-700"
    :pt="{
      body: { class: 'h-full p-4' },
      content: { class: 'h-full flex flex-col gap-4' },
    }"
  >
    <template #content>
      <div
        class="flex items-center justify-between border-b border-surface-700 pb-3"
      >
        <div class="flex items-center gap-2">
          <Button
            label="Copy / Paste Generator"
            icon="fas fa-paste"
            size="small"
            :severity="activeTab === 'paste' ? 'primary' : 'secondary'"
            @click="activeTab = 'paste'"
          />
          <Button
            label="Intigriti Researcher API"
            icon="fas fa-cloud-download-alt"
            size="small"
            :severity="activeTab === 'intigriti' ? 'primary' : 'secondary'"
            @click="activeTab = 'intigriti'"
          />
          <Button
            label="Researcher Settings"
            icon="fas fa-cog"
            size="small"
            :severity="activeTab === 'settings' ? 'primary' : 'secondary'"
            @click="activeTab = 'settings'"
          />
        </div>
        <div class="flex items-center gap-2 text-xs text-surface-400">
          <i class="fas fa-user-shield" />
          <span v-if="config.researcherUsername !== ''">
            {{ config.researcherUsername }}@intigriti.me
          </span>
          <span v-else>No username configured</span>
        </div>
      </div>

      <div
        v-if="activeTab === 'paste'"
        class="flex flex-col gap-3 flex-1 overflow-y-auto"
      >
        <div class="flex items-center justify-between">
          <div class="text-sm font-semibold text-surface-100">
            Generate Scope &amp; Testing Requirements from Raw Text or JSON
          </div>
          <Button
            label="Load Sample Scope"
            icon="fas fa-magic"
            size="small"
            severity="secondary"
            outlined
            @click="loadSample"
          />
        </div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div class="flex flex-col gap-1">
            <label class="text-xs text-surface-300"
              >Program / Target Name</label
            >
            <InputText
              v-model="manualName"
              placeholder="e.g. Acme Corp Bug Bounty"
              class="w-full"
            />
          </div>
          <div class="flex flex-col gap-1">
            <label class="text-xs text-surface-300">
              Custom Request Header Override (optional)
            </label>
            <InputText
              v-model="manualHeader"
              placeholder="e.g. X-Intigriti-Username: {username}"
              class="w-full"
            />
          </div>
          <div class="flex flex-col gap-1">
            <label class="text-xs text-surface-300">
              Custom User-Agent Override (optional)
            </label>
            <InputText
              v-model="manualUserAgent"
              placeholder="e.g. Intigriti-{username}"
              class="w-full"
            />
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-3 items-center">
          <div class="flex flex-col gap-1">
            <label class="text-xs text-surface-300">
              Max Automated Tooling RPS (optional)
            </label>
            <InputNumber
              v-model="manualRps"
              placeholder="Auto-detect from text (e.g. 20)"
              :min="0"
              :max="10000"
              class="w-full"
            />
          </div>
          <div class="flex items-center gap-2 pt-4">
            <Checkbox
              v-model="manualIntigritiMe"
              :binary="true"
              input-id="chk-intigriti-me"
            />
            <label
              for="chk-intigriti-me"
              class="text-xs text-surface-200 cursor-pointer"
            >
              Require @intigriti.me email
            </label>
          </div>
          <div class="flex items-center gap-2 pt-4">
            <Checkbox
              v-model="manualSafeHarbour"
              :binary="true"
              input-id="chk-safe-harbour"
            />
            <label
              for="chk-safe-harbour"
              class="text-xs text-surface-200 cursor-pointer"
            >
              Safe Harbour enabled
            </label>
          </div>
        </div>

        <div class="flex flex-col gap-1 flex-1">
          <label class="text-xs text-surface-300">
            Paste Scope Domains, Rules of Engagement, or Intigriti API JSON
            (supports "In Scope:", "Out of Scope:", "-excluded.com", headers,
            RPS, User-Agent)
          </label>
          <Textarea
            v-model="manualRawInput"
            rows="9"
            class="w-full font-mono text-xs flex-1"
            placeholder="Paste domains, wildcards (*.example.com), out-of-scope hosts, Rules of Engagement text, or Intigriti JSON..."
          />
        </div>

        <div class="flex justify-end">
          <Button
            label="Parse &amp; Generate Scope Profile"
            icon="fas fa-bolt"
            :loading="isParsing"
            @click="handleGenerateFromPaste"
          />
        </div>
      </div>

      <div
        v-else-if="activeTab === 'intigriti'"
        class="flex flex-col gap-3 flex-1 overflow-hidden"
      >
        <div class="grid grid-cols-1 md:grid-cols-12 gap-2 items-end">
          <div class="md:col-span-5 flex flex-col gap-1">
            <label class="text-xs text-surface-300">
              Intigriti Researcher Personal Access Token
            </label>
            <Password
              v-model="tokenInput"
              :feedback="false"
              toggle-mask
              placeholder="Paste Bearer token from app.intigriti.com"
              class="w-full"
              input-class="w-full"
            />
          </div>
          <div class="md:col-span-4 flex flex-col gap-1">
            <label class="text-xs text-surface-300">
              Import by Program GUID or Handle
            </label>
            <InputText
              v-model="directProgramId"
              placeholder="e.g. intigriti or program GUID"
              class="w-full"
              @keyup.enter="handleImportIntigriti(directProgramId)"
            />
          </div>
          <div class="md:col-span-3 flex gap-2">
            <Button
              label="Import ID"
              icon="fas fa-download"
              severity="secondary"
              :loading="
                importingProgramId !== undefined &&
                importingProgramId === directProgramId
              "
              @click="handleImportIntigriti(directProgramId)"
            />
            <Button
              label="Load Programs"
              icon="fas fa-sync"
              :loading="isLoadingPrograms"
              @click="handleFetchPrograms"
            />
          </div>
        </div>

        <div class="flex items-center justify-between gap-2">
          <InputText
            v-model="programSearch"
            placeholder="Filter loaded programs by name, handle, or type..."
            class="w-full text-xs"
          />
          <span class="text-xs text-surface-400 whitespace-nowrap">
            {{ filteredPrograms.length }} program(s)
          </span>
        </div>

        <div class="flex-1 overflow-y-auto border border-surface-700 rounded">
          <DataTable
            :value="filteredPrograms"
            striped-rows
            size="small"
            scrollable
            scroll-height="flex"
          >
            <template #empty>
              <div
                class="p-6 text-center text-surface-400 text-xs flex flex-col items-center gap-2"
              >
                <i class="fas fa-cloud-download-alt text-lg" />
                <span>
                  Enter your Intigriti Researcher API token above and click
                  "Load Programs" to browse and sync scopes.
                </span>
              </div>
            </template>
            <Column field="name" header="Program">
              <template #body="{ data }">
                <div class="flex flex-col">
                  <span class="font-semibold text-xs text-surface-100">
                    {{ data.name }}
                  </span>
                  <span class="text-xs text-surface-400 font-mono">
                    {{ data.handle }}
                  </span>
                </div>
              </template>
            </Column>
            <Column field="type" header="Type" class="text-xs" />
            <Column
              field="confidentialityLevel"
              header="Access"
              class="text-xs"
            />
            <Column field="status" header="Status" class="text-xs" />
            <Column
              field="maxBounty"
              header="Max Bounty"
              class="text-xs font-mono"
            />
            <Column header="Action" class="w-28 text-right">
              <template #body="{ data }">
                <Button
                  label="Import"
                  icon="fas fa-arrow-right"
                  size="small"
                  :loading="importingProgramId === data.id"
                  @click="handleImportIntigriti(data.id)"
                />
              </template>
            </Column>
          </DataTable>
        </div>
      </div>

      <div
        v-else-if="activeTab === 'settings'"
        class="flex flex-col gap-4 flex-1 overflow-y-auto"
      >
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div class="flex flex-col gap-1">
            <label class="text-xs font-semibold text-surface-200">
              Researcher Username / Handle
            </label>
            <InputText
              v-model="usernameInput"
              placeholder="e.g. crypt0"
              class="w-full"
            />
            <span class="text-xs text-surface-400">
              Used to populate &#123;username&#125; in custom headers,
              User-Agent strings, and
              {{
                usernameInput !== "" ? usernameInput : "username"
              }}@intigriti.me.
            </span>
          </div>

          <div class="flex flex-col gap-1">
            <label class="text-xs font-semibold text-surface-200">
              Intigriti Researcher API Token
            </label>
            <Password
              v-model="tokenInput"
              :feedback="false"
              toggle-mask
              placeholder="Personal Access Token"
              class="w-full"
              input-class="w-full"
            />
            <span class="text-xs text-surface-400">
              Endpoint: https://api.intigriti.com/external/researcher/v1
            </span>
          </div>
        </div>

        <div class="flex flex-col gap-3 border-t border-surface-700 pt-3">
          <div class="flex items-center gap-2">
            <Checkbox
              v-model="monitorTrafficInput"
              :binary="true"
              input-id="chk-monitor-traffic"
            />
            <label
              for="chk-monitor-traffic"
              class="text-xs text-surface-200 cursor-pointer"
            >
              Monitor live in-scope proxy traffic for RPS rate limits, required
              headers, and User-Agent compliance
            </label>
          </div>

          <div class="flex items-center gap-2">
            <Checkbox
              v-model="findingsViolationInput"
              :binary="true"
              input-id="chk-findings-violation"
            />
            <label
              for="chk-findings-violation"
              class="text-xs text-surface-200 cursor-pointer"
            >
              Automatically create a Caido Finding when an in-scope request
              violates program RoE requirements

              <div class="flex flex-wrap items-center gap-3 pt-1">
                <div class="flex items-center gap-2">
                  <Checkbox
                    v-model="autoSyncEnabledInput"
                    :binary="true"
                    input-id="chk-auto-sync"
                  />
                  <label
                    for="chk-auto-sync"
                    class="text-xs text-surface-200 cursor-pointer"
                  >
                    Auto-sync active Intigriti program &amp; Caido Scope to
                    alert if assets are pulled or program is suspended
                  </label>
                </div>
                <div class="flex items-center gap-2">
                  <span class="text-xs text-surface-400">Interval (min):</span>
                  <InputNumber
                    v-model="autoSyncIntervalInput"
                    :min="1"
                    :max="120"
                    class="w-20 text-xs"
                  />
                </div>
              </div>
            </label>
          </div>
        </div>

        <div class="flex justify-end">
          <Button
            label="Save Settings"
            icon="fas fa-save"
            @click="handleSaveSettings"
          />
        </div>
      </div>
    </template>
  </Card>
</template>
