<script setup lang="ts">
import type {
  PluginConfig,
  ProgramProfile,
  ScopeSyncReport,
  TrafficStats,
} from "backend";
import Button from "primevue/button";
import Card from "primevue/card";
import { computed, onMounted, onUnmounted, ref, watch } from "vue";

import { ImportPanel } from "@/components/ImportPanel";
import { ProfileDetailPanel } from "@/components/ProfileDetailPanel";
import { useSDK } from "@/plugins/sdk";

const sdk = useSDK();

const config = ref<PluginConfig>({
  intigritiToken: "",
  researcherUsername: "",
  activeProfileId: undefined,
  monitorTraffic: true,
  createFindingsOnViolation: false,
  autoSyncEnabled: true,
  autoSyncIntervalMinutes: 5,
});

const profiles = ref<ProgramProfile[]>([]);
const showImportView = ref(true);
const lastSyncReport = ref<ScopeSyncReport | undefined>(undefined);
const currentCaidoScopeName = ref<string | undefined>(undefined);

const stats = ref<TrafficStats>({
  currentRps: 0,
  peakRps: 0,
  totalInScopeRequests: 0,
  missingHeaderCount: 0,
  missingUserAgentCount: 0,
  rpsLimitExceededCount: 0,
  lastViolation: undefined,
});

const activeProfile = computed(() =>
  profiles.value.find((p) => p.id === config.value.activeProfileId),
);

const loadInitialData = async () => {
  const cfgRes = await sdk.backend.getConfig();
  const profRes = await sdk.backend.getProfiles();
  const statsRes = await sdk.backend.getTrafficStats();

  if (cfgRes.kind === "Ok") {
    config.value = cfgRes.value;
  }
  if (profRes.kind === "Ok") {
    profiles.value = profRes.value;
    if (
      profRes.value.length > 0 &&
      config.value.activeProfileId !== undefined
    ) {
      showImportView.value = false;
    }
  }
  if (statsRes.kind === "Ok") {
    stats.value = statsRes.value;
  }
};

const handleSelectProfile = async (profileId: string) => {
  const res = await sdk.backend.setActiveProfile(profileId);
  if (res.kind === "Ok") {
    config.value = res.value;
    showImportView.value = false;
  }
};

const handleDeleteProfile = async (profileId: string) => {
  const res = await sdk.backend.deleteProfile(profileId);
  if (res.kind === "Ok") {
    profiles.value = profiles.value.filter((p) => p.id !== profileId);
    const cfgRes = await sdk.backend.getConfig();
    if (cfgRes.kind === "Ok") {
      config.value = cfgRes.value;
    }
    if (profiles.value.length === 0) {
      showImportView.value = true;
    }
  }
};

const handleProfileImported = (profile: ProgramProfile) => {
  const idx = profiles.value.findIndex((p) => p.id === profile.id);
  if (idx !== -1) {
    profiles.value.splice(idx, 1);
  }
  profiles.value.unshift(profile);
  config.value = {
    ...config.value,
    activeProfileId: profile.id,
  };
  showImportView.value = false;
};

const handleProfileUpdated = (updated: ProgramProfile) => {
  profiles.value = profiles.value.map((p) =>
    p.id === updated.id ? updated : p,
  );
};

const handleConfigUpdated = (nextConfig: PluginConfig) => {
  config.value = nextConfig;
};

const handleResetStats = async () => {
  const res = await sdk.backend.resetTrafficStats();
  if (res.kind === "Ok") {
    stats.value = res.value;
  }
};

const runProgramSync = async (isManual: boolean) => {
  const current = activeProfile.value;
  if (current === undefined || current.source !== "intigriti") {
    return;
  }

  const res = await sdk.backend.syncIntigritiProfile(current.id);
  if (res.kind === "Error") {
    if (isManual) {
      sdk.window.showToast(res.error, { variant: "error" });
    }
    return;
  }

  const report = res.value;
  lastSyncReport.value = report;
  handleProfileUpdated(report.updatedProfile);

  if (report.hasChanges || report.isSuspendedOrClosed) {
    const scopeName = `[Scopey] ${report.updatedProfile.name}`;
    const existingScope = sdk.scopes
      .getScopes()
      .find(
        (s) => s.name === scopeName || s.name === report.updatedProfile.name,
      );
    if (existingScope !== undefined) {
      await sdk.scopes.updateScope(existingScope.id, {
        name: scopeName,
        allowlist: report.updatedProfile.allowlist,
        denylist: report.updatedProfile.denylist,
      });
    }

    const variant =
      report.isSuspendedOrClosed ||
      report.removedInScope.length > 0 ||
      report.addedOutOfScope.length > 0
        ? "warning"
        : "info";

    sdk.window.showToast(`[Scopey Sync] ${report.summary}`, { variant });
  } else if (isManual) {
    sdk.window.showToast(report.summary, { variant: "success" });
  }
};

let statsTimer: ReturnType<typeof setInterval> | undefined = undefined;
let syncTimer: ReturnType<typeof setInterval> | undefined = undefined;
let scopeListener: { stop: () => void } | undefined = undefined;

const setupSyncTimer = () => {
  if (syncTimer !== undefined) {
    clearInterval(syncTimer);
    syncTimer = undefined;
  }
  if (!config.value.autoSyncEnabled) {
    return;
  }
  const intervalMs =
    Math.max(1, config.value.autoSyncIntervalMinutes) * 60 * 1000;
  syncTimer = setInterval(() => {
    void runProgramSync(false);
  }, intervalMs);
};

watch(
  () => [config.value.autoSyncEnabled, config.value.autoSyncIntervalMinutes],
  () => {
    setupSyncTimer();
  },
);

onMounted(() => {
  void loadInitialData();
  const activeCaidoScope = sdk.scopes.getCurrentScope();
  currentCaidoScopeName.value = activeCaidoScope?.name;

  scopeListener = sdk.scopes.onCurrentScopeChange((event) => {
    const matchedScope = sdk.scopes
      .getScopes()
      .find((s) => s.id === event.scopeId);
    currentCaidoScopeName.value = matchedScope?.name;
    if (matchedScope !== undefined) {
      const cleanName = matchedScope.name.replace(/^\[Scopey\]\s*/i, "");
      const matchedProfile = profiles.value.find(
        (p) =>
          p.name.toLowerCase() === cleanName.toLowerCase() ||
          p.handle.toLowerCase() === cleanName.toLowerCase(),
      );
      if (
        matchedProfile !== undefined &&
        matchedProfile.id !== config.value.activeProfileId
      ) {
        void handleSelectProfile(matchedProfile.id);
      }
    }
  });

  statsTimer = setInterval(async () => {
    const res = await sdk.backend.getTrafficStats();
    if (res.kind === "Ok") {
      stats.value = res.value;
    }
  }, 2000);

  setupSyncTimer();
});

onUnmounted(() => {
  if (statsTimer !== undefined) {
    clearInterval(statsTimer);
  }
  if (syncTimer !== undefined) {
    clearInterval(syncTimer);
  }
  if (scopeListener !== undefined) {
    scopeListener.stop();
  }
});
</script>

<template>
  <div
    class="h-full w-full flex gap-3 p-3 bg-surface-900 text-surface-100 overflow-hidden"
  >
    <Card
      class="w-72 shrink-0 h-full border border-surface-700"
      :pt="{
        body: { class: 'h-full p-3' },
        content: { class: 'h-full flex flex-col gap-3' },
      }"
    >
      <template #content>
        <div
          class="flex items-center justify-between border-b border-surface-700 pb-2.5"
        >
          <div class="flex items-center gap-2">
            <i class="fas fa-crosshairs text-sm" />
            <span class="font-bold text-sm tracking-wide">Scopey</span>
          </div>
          <Button
            label="Import / New"
            icon="fas fa-plus"
            size="small"
            :severity="showImportView ? 'primary' : 'secondary'"
            @click="showImportView = true"
          />
        </div>

        <div
          class="text-xs text-surface-400 font-semibold uppercase tracking-wider"
        >
          Saved Programs ({{ profiles.length }})
        </div>

        <div class="flex-1 overflow-y-auto flex flex-col gap-1.5">
          <div
            v-for="item in profiles"
            :key="item.id"
            class="p-2.5 rounded border cursor-pointer flex items-center justify-between gap-2 transition-colors"
            :class="
              !showImportView && config.activeProfileId === item.id
                ? 'bg-surface-700 border-surface-500'
                : 'bg-surface-800 border-surface-700 hover:bg-surface-700'
            "
            @click="handleSelectProfile(item.id)"
          >
            <div class="flex flex-col min-w-0 flex-1">
              <div class="flex items-center gap-1.5">
                <i
                  class="text-xs"
                  :class="
                    item.source === 'intigriti'
                      ? 'fas fa-cloud text-surface-300'
                      : 'fas fa-file-alt text-surface-400'
                  "
                />
                <span class="text-xs font-semibold truncate text-surface-100">
                  {{ item.name }}
                </span>
              </div>
              <div
                class="text-xs text-surface-400 flex items-center gap-2 mt-0.5"
              >
                <span>+{{ item.allowlist.length }}</span>
                <span>-{{ item.denylist.length }}</span>
                <span
                  v-if="item.testingRequirements.automatedTooling !== undefined"
                >
                  {{ item.testingRequirements.automatedTooling }} RPS
                </span>
              </div>
            </div>
            <Button
              icon="fas fa-trash"
              size="small"
              severity="secondary"
              text
              @click.stop="handleDeleteProfile(item.id)"
            />
          </div>

          <div
            v-if="profiles.length === 0"
            class="p-4 text-center text-xs text-surface-400 border border-dashed border-surface-700 rounded"
          >
            No scope profiles yet. Import from Intigriti API or paste raw scope
            text.
          </div>
        </div>

        <div
          v-if="currentCaidoScopeName !== undefined"
          class="p-2 rounded bg-surface-800 border border-surface-700 text-xs flex items-center justify-between gap-1"
        >
          <span class="text-surface-400">Caido Scope:</span>
          <span class="font-mono text-surface-200 truncate">
            {{ currentCaidoScopeName }}
          </span>
        </div>

        <div
          v-if="
            lastSyncReport !== undefined &&
            (lastSyncReport.hasChanges || lastSyncReport.isSuspendedOrClosed)
          "
          class="p-2 rounded bg-surface-800 border border-surface-500 text-xs flex flex-col gap-1"
        >
          <div class="font-semibold text-surface-100 flex items-center gap-1">
            <i class="fas fa-bell" />
            <span>Scope / Program Change</span>
          </div>
          <span class="text-surface-300" :title="lastSyncReport.summary">
            {{ lastSyncReport.summary }}
          </span>
        </div>

        <div
          v-if="stats.lastViolation !== undefined"
          class="p-2 rounded bg-surface-800 border border-surface-600 text-xs flex flex-col gap-1"
        >
          <div class="font-semibold text-surface-200 flex items-center gap-1">
            <i class="fas fa-exclamation-triangle" />
            <span>Last RoE Alert</span>
          </div>
          <span class="text-surface-400 truncate" :title="stats.lastViolation">
            {{ stats.lastViolation }}
          </span>
        </div>
      </template>
    </Card>

    <div class="flex-1 h-full min-w-0 overflow-hidden">
      <ImportPanel
        v-if="showImportView || activeProfile === undefined"
        :config="config"
        @profile-imported="handleProfileImported"
        @config-updated="handleConfigUpdated"
      />
      <ProfileDetailPanel
        v-else
        :profile="activeProfile"
        :config="config"
        :stats="stats"
        @profile-updated="handleProfileUpdated"
        @stats-reset="handleResetStats"
        @sync-requested="runProgramSync(true)"
      />
    </div>
  </div>
</template>
