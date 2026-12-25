import { Suite, UserError } from './suite.mjs'

const [root, name, mode, ...args] = process.argv.slice(2)
try {
  if (mode === '--check') {
    const report = new Suite(root, name).check()
    for (const line of report.errors) console.log('錯誤  ' + line)
    for (const line of report.notes) console.log('注意  ' + line)
    console.log(`${report.total} 份答案，已定稿 ${report.confirmed}，格式錯誤 ${report.errors.length}`)
    process.exitCode = report.errors.length ? 1 : 0
  } else if (mode === '--ready') {
    const [caseId] = args
    if (args.length > 1 || caseId === '') throw new UserError('用法：--ready [題號]')
    console.log(JSON.stringify(new Suite(root, name).ready({ caseId }), null, 2))
  }
} catch (error) {
  console.error(error instanceof UserError ? error.message : error)
  process.exitCode = 1
}
