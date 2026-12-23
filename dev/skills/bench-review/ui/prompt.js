// 完整提示詞只在這裡組成：題目、空一行、背景。網頁、重寫和評審都用同一份。
export const tidy = text => text.replace(/\r\n?/g, '\n').replace(/^[^\S\n]+$/gm, '')
export const promptOf = ({ question, source }) => [question, source].filter(Boolean).join('\n\n')
