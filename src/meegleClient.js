const axios = require('axios')
const { MEEGLE, RELEASE_VERSION_FIELDS, VERSION_ASSOCIATED_SPRINT_FIELD } = require('./config')

let mcpCallId = 1

async function callMcp(toolName, args) {
  const id = mcpCallId++
  const resp = await axios.post(
    MEEGLE.MCP_URL,
    { jsonrpc: '2.0', method: 'tools/call', params: { name: toolName, arguments: args }, id },
    { headers: { 'X-Mcp-Token': MEEGLE.MCP_TOKEN, 'Content-Type': 'application/json' } }
  )
  const result = resp.data?.result
  if (result?.isError) {
    const msg = result?.content?.[0]?.text || 'MCP error'
    throw new Error(`MCP ${toolName} error: ${msg}`)
  }
  const text = result?.content?.[0]?.text
  if (!text) return null
  try { return JSON.parse(text) } catch { return text }
}

// Search for active Version work items that have a specific service field = version value
async function findVersionsByServiceField(fieldKey, versionValue) {
  const fieldName = RELEASE_VERSION_FIELDS[fieldKey] || fieldKey
  // Search for both "1.0.56" and "v1.0.56" formats
  const vWithPrefix = versionValue.startsWith('v') ? versionValue : `v${versionValue}`
  const vWithout = versionValue.startsWith('v') ? versionValue.slice(1) : versionValue
  const mql = `SELECT \`work_item_id\`, \`name\`, \`${fieldKey}\`, \`${VERSION_ASSOCIATED_SPRINT_FIELD}\` FROM \`${MEEGLE.SPACE_NAME}\`.\`Version\` WHERE \`${fieldKey}\` = '${vWithout}' OR \`${fieldKey}\` = '${vWithPrefix}'`
  const result = await callMcp('search_by_mql', {
    project_key: MEEGLE.PROJECT_KEY,
    mql,
    group_pagination_list: [{ page_num: 1 }],
  })
  if (!result?.data?.['1']) return []
  return result.data['1'].map(item => {
    const fields = {}
    for (const f of item.moql_field_list) {
      fields[f.key] = f.value
    }
    return {
      work_item_id: String(fields.work_item_id?.long_value || ''),
      name: fields.name?.string_value || '',
      associated_sprint: fields[VERSION_ASSOCIATED_SPRINT_FIELD]?.key_label_value_list || [],
    }
  })
}

// Get all Release version service field values for a Version work item
async function getVersionServiceFields(workItemId) {
  const fieldKeys = Object.keys(RELEASE_VERSION_FIELDS)
  const selectFields = fieldKeys.map(k => `\`${k}\``).join(', ')
  const mql = `SELECT \`work_item_id\`, \`name\`, ${selectFields} FROM \`${MEEGLE.SPACE_NAME}\`.\`Version\` WHERE \`work_item_id\` = ${workItemId}`
  const result = await callMcp('search_by_mql', {
    project_key: MEEGLE.PROJECT_KEY,
    mql,
    group_pagination_list: [{ page_num: 1 }],
  })
  if (!result?.data?.['1']?.[0]) return {}
  const item = result.data['1'][0]
  const fields = {}
  for (const f of item.moql_field_list) {
    if (f.value?.string_value) {
      // Normalize version values: strip "v" prefix (e.g. "v1.0.56" → "1.0.56")
      const val = f.value.string_value
      fields[f.key] = val.match(/^v\d/) ? val.slice(1) : val
    }
  }
  return fields
}

// Get all nodes of a work item and find the one matching nodeName
async function findNode(workItemId, workItemTypeKey, nodeName) {
  const result = await callMcp('get_node_detail', {
    project_key: MEEGLE.PROJECT_KEY,
    work_item_type_key: workItemTypeKey,
    work_item_id: String(workItemId),
  })
  if (!result?.list) return null
  return result.list.find(n => n.basic.name === nodeName) || null
}

// Transition a node (confirm = advance, rollback = go back)
// formData: optional array of { field_key, field_value } for required node form fields
async function transitionNode(workItemId, nodeKey, action = 'confirm', formData = null) {
  const args = {
    project_key: MEEGLE.PROJECT_KEY,
    work_item_id: String(workItemId),
    node_id: nodeKey,
    action,
  }
  if (formData) args.form_data = formData
  return callMcp('transition_node', args)
}

// Complete the Release PROD node and write completion time to "Updated at" form field
async function completeReleaseProdNode(versionId) {
  const node = await findNode(versionId, MEEGLE.VERSION_TYPE, 'Release PROD')
  if (!node) throw new Error('Release PROD node not found')
  if (node.basic.status === 'finished') {
    console.log(`[Meegle] Release PROD for ${versionId} already completed`)
    return false
  }
  if (node.basic.status !== 'doing') {
    console.log(`[Meegle] Release PROD for ${versionId} is not active (status: ${node.basic.status}), skipping`)
    return false
  }
  const now = String(Date.now())
  console.log(`[Meegle] Completing Release PROD for ${versionId}, Updated at = ${now}`)
  await transitionNode(versionId, node.basic.node_key, 'confirm', [
    { field_key: 'updated_at', field_value: now }
  ])
  return true
}

// Advance a work item through nodes until it reaches targetNodeName
// Completes each "doing" node in sequence
async function advanceToNode(workItemId, workItemTypeKey, targetNodeName) {
  const nodeOrder = await callMcp('get_node_detail', {
    project_key: MEEGLE.PROJECT_KEY,
    work_item_type_key: workItemTypeKey,
    work_item_id: String(workItemId),
  })
  if (!nodeOrder?.list) throw new Error(`Cannot get node detail for ${workItemId}`)

  const nodes = nodeOrder.list
  // Find target node
  const targetNode = nodes.find(n => n.basic.name === targetNodeName)
  if (!targetNode) throw new Error(`Node "${targetNodeName}" not found in work item ${workItemId}`)

  // If already at target (doing) or past (finished), nothing to do
  const targetStatus = targetNode.basic.status
  if (targetStatus === 'doing') {
    console.log(`[Meegle] Work item ${workItemId} already at "${targetNodeName}" (doing)`)
    return false
  }
  if (targetStatus === 'finished') {
    console.log(`[Meegle] Work item ${workItemId} already past "${targetNodeName}" (finished)`)
    return false
  }

  // Complete all "doing" nodes that come before the target
  let advanced = false
  for (const node of nodes) {
    if (node.basic.name === targetNodeName) break
    if (node.basic.status === 'doing') {
      console.log(`[Meegle] Completing node "${node.basic.name}" (${node.basic.node_key}) for work item ${workItemId}`)
      await transitionNode(workItemId, node.basic.node_key, 'confirm')
      advanced = true
    }
  }
  return advanced
}

// Get Versions associated with a Sprint
async function getSprintVersions(sprintId) {
  const mql = `SELECT \`work_item_id\`, \`name\`, \`field_6bbd1d\` FROM \`${MEEGLE.SPACE_NAME}\`.\`Sprint\` WHERE \`work_item_id\` = ${sprintId}`
  const result = await callMcp('search_by_mql', {
    project_key: MEEGLE.PROJECT_KEY,
    mql,
    group_pagination_list: [{ page_num: 1 }],
  })
  if (!result?.data?.['1']?.[0]) return []
  const item = result.data['1'][0]
  for (const f of item.moql_field_list) {
    if (f.key === 'field_6bbd1d' && f.value?.key_label_value_list) {
      return f.value.key_label_value_list.map(v => ({ id: v.key, name: v.label }))
    }
  }
  return []
}

// Check if a Version's "Release PROD" node is finished
async function isVersionReleaseProdFinished(versionId) {
  const node = await findNode(versionId, MEEGLE.VERSION_TYPE, 'Release PROD')
  return node?.basic?.status === 'finished'
}

// Check if a Version's "Release PROD" node is doing (active)
async function isVersionAtReleaseProd(versionId) {
  const node = await findNode(versionId, MEEGLE.VERSION_TYPE, 'Release PROD')
  return node?.basic?.status === 'doing'
}

module.exports = {
  findVersionsByServiceField,
  getVersionServiceFields,
  findNode,
  transitionNode,
  advanceToNode,
  completeReleaseProdNode,
  getSprintVersions,
  isVersionReleaseProdFinished,
  isVersionAtReleaseProd,
}
