// score-x 的出題基準：題目在 plan/dev/，三個模型各出一份題。plan/validation/ 是驗證題，不讀。
export const name = 'score-x'

export const detect = files => files.has('plan/dev') && files.has('first/dev') && files.has('cross-model/records.json')

export function read(files) {
  const records = files.json('cross-model/records.json')
  const order = ['easy', 'medium', 'hard']
  return files.list('plan/dev').filter(file => file.endsWith('.json')).map(file => files.json('plan/dev/' + file))
    .sort((a, b) => order.indexOf(a.difficulty) - order.indexOf(b.difficulty))
    .map(({ local_id: id, category, question, text }) => ({
      id, description: category, question, source: text,
      answers: [files.json(`first/dev/${id}-generate.json`), records[`luna-${id}-generate`], records[`flash-${id}-generate`]].map(record => record?.body).filter(Boolean),
    }))
}
