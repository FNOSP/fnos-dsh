<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'

interface LogicTreeMap {
  fit: () => Promise<void>
  destroy: () => void
}

const props = defineProps<{ source: string }>()
const wrapper = ref<HTMLElement>()
const svg = ref<SVGSVGElement>()
const fullscreen = ref(false)
let map: LogicTreeMap | undefined
let observer: ResizeObserver | undefined

const fit = async (): Promise<void> => {
  await map?.fit()
}

const toggleFullscreen = async (): Promise<void> => {
  fullscreen.value = !fullscreen.value
  await nextTick()
  window.setTimeout(() => { void fit() }, 60)
}

onMounted(async () => {
  const [{ Transformer }, { Markmap }] = await Promise.all([
    import('markmap-lib'),
    import('markmap-view'),
  ])
  const transformer = new Transformer()
  const { root } = transformer.transform(props.source)
  map = Markmap.create(svg.value as SVGSVGElement, {
    autoFit: true,
    duration: 0,
    maxWidth: 280,
    maxInitialScale: 1,
    colorFreezeLevel: 2,
  }, root) as LogicTreeMap
  await map.fit()
  observer = new ResizeObserver(() => { void fit() })
  if (wrapper.value !== undefined) observer.observe(wrapper.value)
})

onBeforeUnmount(() => {
  observer?.disconnect()
  map?.destroy()
})

defineExpose({ fit })
</script>

<template>
  <div ref="wrapper" class="logic-tree" :class="{ 'is-fullscreen': fullscreen }">
    <svg ref="svg" class="logic-tree-svg" />
    <div class="logic-tree-actions">
      <button type="button" title="适应视图" aria-label="适应视图" @click="fit">
        适应
      </button>
      <button type="button" title="全屏" aria-label="全屏" @click="toggleFullscreen">
        {{ fullscreen ? '退出全屏' : '全屏' }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.logic-tree {
  position: relative;
  width: 100%;
  height: 1400px;
  margin: 16px 0 24px;
  overflow: hidden;
  border: 1px solid var(--vp-c-divider);
  border-radius: 14px;
  background: var(--docs-gradient-soft);
}

.logic-tree.is-fullscreen {
  position: fixed;
  inset: 0;
  z-index: 1000;
  height: auto;
  margin: 0;
  border: 0;
  border-radius: 0;
  background: var(--vp-c-bg);
}

.logic-tree-svg {
  display: block;
  width: 100%;
  height: 100%;
}

.logic-tree-actions {
  position: absolute;
  right: 12px;
  bottom: 12px;
  z-index: 2;
  display: flex;
  gap: 6px;
}

.logic-tree-actions button {
  padding: 5px 9px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 7px;
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
  font-size: 12px;
  cursor: pointer;
}

.logic-tree-actions button:hover {
  border-color: var(--vp-c-brand-1);
  color: var(--vp-c-brand-1);
}
</style>
