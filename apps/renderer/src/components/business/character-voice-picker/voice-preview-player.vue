<template>
  <voice-player v-if="current" :key="current.key" v-model:wave="wave" :voice="current.voice" @close="stop" />
</template>

<script setup lang="ts">
import VoicePlayer from '@/components/business/voice-player/index.vue';
import { useVoicePreviewControls } from '@/composables';

const { current, wave, stop } = useVoicePreviewControls();
</script>
