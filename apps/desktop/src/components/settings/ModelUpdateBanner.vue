<script setup lang="ts">
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@teneo/ui/components/alert";
import { Button } from "@teneo/ui/components/button";
import { computed, ref } from "vue";
import SparklesIcon from "~icons/tabler/sparkles";

import { useModelUpdate } from "@/composables/useLocalAi";

const model = useModelUpdate();
const hasFailed = ref(false);

const buttonLabel = computed(() => {
  if (!model.value?.downloading)
    return hasFailed.value ? "Try again" : "Download";
  const share = model.value.downloadedBytes / model.value.bytes;
  return share < 1 ? `${Math.floor(share * 100)}%` : "Verifying…";
});

async function download(): Promise<void> {
  hasFailed.value = false;
  try {
    await tiny.api.call("localAiDownload", { id: model.value?.id });
  } catch {
    hasFailed.value = true;
  }
}
</script>

<template>
  <Alert
    v-if="model"
    class="border-primary/30 bg-primary/10 dark:bg-primary/15 mx-auto mt-4 max-w-2xl shrink-0 has-data-[slot=alert-action]:pr-32">
    <SparklesIcon aria-hidden="true" class="text-primary!" />
    <AlertTitle>{{ model.name }} is ready to download</AlertTitle>
    <AlertDescription class="text-foreground/60 text-xs">
      <span v-if="hasFailed" role="alert">
        The download couldn’t be completed or verified.
      </span>
      <template v-else>
        The new Local AI model finds more passwords and codes. Until you
        download it, some ordinary text may stay hidden.
      </template>
    </AlertDescription>
    <AlertAction class="top-1/2 -translate-y-1/2">
      <Button
        size="sm"
        class="min-w-20 tabular-nums"
        :disabled="model.downloading"
        @click="download">
        {{ buttonLabel }}
      </Button>
    </AlertAction>
  </Alert>
</template>
