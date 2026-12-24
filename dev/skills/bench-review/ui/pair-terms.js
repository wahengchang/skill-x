// 盲選的選項、標籤與評語對象。網頁和服務共用同一份，紀錄存的是英文代號。
export const CHOICES = { A: 'A 比較好', B: 'B 比較好', tie: '差不多', neither: '兩個都不行' }
export const TAGS = {
  'too-long': '字太多', 'unclear-diagram': '圖不好懂', 'clear-point': '重點清楚',
  shareable: '方便拿去溝通', 'missing-detail': '缺少細節', incorrect: '內容有誤',
}
export const TARGETS = { A: 'A', B: 'B', overall: '整題' }

// 只留有內容的部分，順序固定，才能比較兩份評語是否相同。空白就是空白，不補任何值。
export const tidyFeedback = feedback => Object.fromEntries(Object.keys(TARGETS).flatMap(target => {
  const { tags = [], comment = '' } = feedback?.[target] ?? {}
  const kept = { ...(tags.length && { tags: Object.keys(TAGS).filter(tag => tags.includes(tag)) }), ...(comment.trim() && { comment: comment.trim() }) }
  return Object.keys(kept).length ? [[target, kept]] : []
}))
export const sameFeedback = (a, b) => JSON.stringify(tidyFeedback(a)) === JSON.stringify(tidyFeedback(b))
