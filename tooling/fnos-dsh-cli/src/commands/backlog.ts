import { program } from '../program.js'
import { runBacklogBoard } from '../core/backlog.js'

program
  .command('backlog:board', { hidden: true })
  .description('Run the Backlog board inside Turbo with a fixed local address')
  .action(async () => {
    await runBacklogBoard()
  })
