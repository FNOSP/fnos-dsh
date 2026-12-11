<script setup lang="ts">
import { dshConnectorTree } from '../dsh-connector-tree'
import LogicTree from './LogicTree.vue'
</script>

<template>
  <LogicTree :source="dshConnectorTree" />
</template>
