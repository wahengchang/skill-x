import { hash } from './packets.mjs'

export function answerText(body, metadata) {
  const fields = Object.entries(metadata).map(([key, value]) =>
    `${key}: ${key === 'status' ? value : JSON.stringify(value)}`)
  return ['---', ...fields, '---', body].join('\n')
}

export function confirmedAnswer(suite, item, n, body, metadata) {
  const approval = hash(JSON.stringify([
    suite, item.id, n, item.basis, item.rules, body, metadata.score, metadata.ai_score, metadata.reason,
  ]))
  return answerText(body, { ...metadata, status: 'confirmed', basis: item.basis, approval_hash: approval })
}
