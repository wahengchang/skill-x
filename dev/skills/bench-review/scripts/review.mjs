// 呼叫端保存啟動時的版本、實際作答、歷史清單。寫回前重新取得 suite.ready()。
import { createHash } from 'node:crypto'
import { UserError } from './suite.mjs'

const digest = body => createHash('sha256').update(body).digest('hex')
const text = value => typeof value === 'string' && !!value.trim()

export function validateReview(current, run, review, history = []) {
  const fail = field => { throw new UserError(`評閱 ${run?.id ?? '?'}：${field}`, 422) }
  if (!run || !text(run.runId) || !text(run.body)) fail('缺少 runId 或作答 body')
  const item = current.find(c => c.id === run.id && c.suite === run.suite)
  if (!item || item.version !== run.version) fail('題號或 version 已失效，請重新執行')
  if (!review || !text(review.reviewId) || history.some(r => r.reviewId === review.reviewId)) fail('reviewId 缺少或已存在')
  for (const key of ['suite', 'id', 'version', 'runId']) if (review[key] !== run[key]) fail(key + ' 與執行紀錄不符')
  if (review.answerHash !== digest(run.body)) fail('answerHash 與原答不符')
  if (item.scale === null) {
    if (review.score !== null || !item.criteria?.length || !review.decisions ||
        Object.keys(review.decisions).length !== item.criteria.length ||
        !item.criteria.every(k => Object.hasOwn(review.decisions, k) && typeof review.decisions[k] === 'boolean'))
      fail('逐項評閱須完整，score 必須為 null')
  } else if (!item.scale.includes(review.score)) fail('score 缺少或超出量尺')
  if (!text(review.reason) || !text(review.rater)) fail('缺少 reason 或 rater')
  if (history.some(r => r.runId === run.runId && r.suite === run.suite && r.id === run.id &&
      (r.version !== run.version || r.answerHash !== review.answerHash))) fail('同一 runId 不可換版或覆換原答')
  const { reviewId, suite, id, version, runId, answerHash, score, reason, rater } = review
  return { reviewId, suite, id, version, runId, answerHash, score, reason, rater,
    ...(item.scale === null && { decisions: { ...review.decisions } }) }
}
