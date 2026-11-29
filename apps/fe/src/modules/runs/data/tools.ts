// Every engine tool the app names, and the words and motion each place uses for it, in one list
// (they were six tables that drifted apart). Add a new tool here.

/**
 * Which thinking orb a step shows while it runs, by what kind of work it is (Ancung, 10 Nov), so
 * the motion says what the Mind is doing. Only the free states of thinking-orbs.
 */
export type StepOrb = "searching" | "connecting" | "composing" | "working" | "solving" | "breathing" | "listening"

export type ToolWords = {
  /** The step row while it runs ("Checking the balance"), also an approval card's title. */
  doing: string
  /** The step row once done ("Checked the balance"). */
  done: string
  /** The orb while it runs; acting on something ("working") when left out. */
  orb?: StepOrb
  /** Its bubble's name in the live view, when it has its own bubble. */
  node?: string
  /** What the live view's card says it does. */
  about?: string
  /** What the owner said yes or no to ("Declining the meeting"), for tools that ask first. */
  thing?: string
}

export const TOOLS: Record<string, ToolWords> = {
  // Reading and looking things up: a scan sweeps a globe.
  get_balance: { doing: "Checking the balance", done: "Checked the balance", orb: "searching" },
  list_payments: { doing: "Looking at past payments", done: "Looked at past payments", orb: "searching" },
  check_address: {
    doing: "Looking up an address",
    done: "Looked up an address",
    orb: "searching",
    node: "Address check",
    about: "Looks up a 0x address on Celo: a wallet or a contract, and what it holds. It can only read.",
  },
  check_transfer: {
    doing: "Checking for a payment",
    done: "Checked for a payment",
    orb: "searching",
    node: "Transfer check",
    about: "Checks a transaction on Celo by its hash: whether it went through and what it paid. It can only read.",
  },
  gmail_list_emails: { doing: "Reading your inbox", done: "Read your inbox", orb: "searching" },
  gmail_read_email: { doing: "Reading an email", done: "Read an email", orb: "searching" },
  googlecalendar_list_events: { doing: "Checking your calendar", done: "Checked your calendar", orb: "searching" },
  googlecalendar_find_free_time: { doing: "Looking for free time", done: "Looked for free time", orb: "searching" },
  mail_list: { doing: "Checking its inbox", done: "Checked its inbox", orb: "searching" },
  mail_read: { doing: "Reading an email", done: "Read an email", orb: "searching" },
  skill: { doing: "Picking up a skill", done: "Picked up a skill", orb: "searching" },
  skill_read: { doing: "Picking up a skill", done: "Picked up a skill", orb: "searching" },
  skill_search: {
    doing: "Looking for a skill",
    done: "Looked for a skill",
    orb: "searching",
    node: "Skill search",
    about: "Finds the right skill for a task.",
  },
  // Reaching a website or an API: a constellation wires itself.
  http_request: {
    doing: "Calling a website",
    done: "Called a website",
    orb: "connecting",
    node: "Websites",
    about: "Calls the websites you allowed, with your saved keys kept out of sight.",
  },
  // Writing: an undulating sash.
  gmail_create_draft: { doing: "Saving a draft in Gmail", done: "Saved a draft in Gmail", orb: "composing", thing: "the draft" },
  mail_send: { doing: "Sending an email", done: "Sent an email", orb: "composing", thing: "the email" },
  mail_send_to_owner: { doing: "Sending you an email", done: "Sent you an email", orb: "composing" },
  // Acting on something: particles on orbits.
  send_payment: { doing: "Sending a payment", done: "Sent a payment", orb: "working" },
  googlecalendar_create_event: { doing: "Adding to your calendar", done: "Added to your calendar", orb: "working", thing: "the event" },
  googlecalendar_create_meeting: { doing: "Scheduling a meeting", done: "Scheduled a meeting", orb: "working", thing: "the meeting" },
  googlecalendar_block_time: { doing: "Blocking time in your calendar", done: "Blocked time in your calendar", orb: "working" },
  googlecalendar_move_event: { doing: "Moving an event", done: "Moved an event", orb: "working", thing: "the move" },
  gmail_organize: { doing: "Tidying your inbox", done: "Tidied your inbox", orb: "working", thing: "the inbox clean-up" },
  // Paying for things from the owner's Altana wallet (each asks first; the session key's caps still apply on chain).
  market_hire: { doing: "Hiring an agent", done: "Hired an agent", orb: "working", node: "Hire an agent", about: "Pays one marketplace agent for one request, up to the price you approved.", thing: "the hire" },
  pay_x402: { doing: "Paying for a website's answer", done: "Paid for a website's answer", orb: "connecting", node: "Paid request", about: "Pays a website that asks for payment (x402), up to the price you approved.", thing: "the paid request" },
  fx_swap: { doing: "Converting a stablecoin", done: "Converted a stablecoin", orb: "working", node: "Convert", about: "Converts between USDT and a local stablecoin on Textile FX.", thing: "the conversion" },
  bridge_send: { doing: "Moving funds to another chain", done: "Moved funds to another chain", orb: "working", node: "Move to a chain", about: "Moves a stablecoin to another chain through LI.FI.", thing: "the transfer" },
  topup_credits: { doing: "Adding to your credits", done: "Added to your credits", orb: "working", node: "Credits", about: "Tops up your HelloFugu credits from the wallet.", thing: "the top-up" },
  // Working something out.
  get_time: { doing: "Checking the time", done: "Checked the time", orb: "solving", node: "Clock", about: "Tells the date and time on your clock." },
  add_numbers: { doing: "Adding numbers", done: "Added numbers", orb: "solving", node: "Calculator", about: "Adds numbers exactly instead of guessing." },
  // The skills for the five tracks (#194, #211). Reading or looking up: searching.
  // The agent marketplace on Celo: services other agents sell per request (it pays nothing to search).
  market_search: { doing: "Searching the agent marketplace", done: "Searched the agent marketplace", orb: "searching", node: "Agent marketplace", about: "Searches the agent marketplace on Celo for services other agents sell. It pays nothing." },
  // Quotes: a preview only, nothing is sent.
  fx_quote: { doing: "Getting a conversion quote", done: "Got a conversion quote", orb: "searching", node: "Conversion quote", about: "Asks Textile FX what a conversion would give. It pays nothing." },
  bridge_quote: { doing: "Getting a quote to move funds", done: "Got a quote to move funds", orb: "searching", node: "Chain quote", about: "Asks LI.FI what would arrive on another chain, the fees and the time. Nothing is sent." },
  googledrive_find_files: { doing: "Looking in your Google Drive", done: "Looked in your Google Drive", orb: "searching", node: "Drive search" },
  googledocs_read_document: { doing: "Reading a Google Doc", done: "Read a Google Doc", orb: "searching", node: "Read a Doc" },
  googlesheets_find_spreadsheets: { doing: "Looking for a spreadsheet", done: "Found your spreadsheets", orb: "searching", node: "Find sheets" },
  googlesheets_read_range: { doing: "Reading a spreadsheet", done: "Read a spreadsheet", orb: "searching", node: "Read a sheet" },
  notion_search: { doing: "Searching your Notion", done: "Searched your Notion", orb: "searching", node: "Notion search" },
  notion_read_page: { doing: "Reading a Notion page", done: "Read a Notion page", orb: "searching", node: "Read a page" },
  notion_query_database: { doing: "Reading a Notion database", done: "Read a Notion database", orb: "searching", node: "Notion rows" },
  outlook_list_emails: { doing: "Reading your Outlook inbox", done: "Read your Outlook inbox", orb: "searching", node: "Outlook inbox" },
  outlook_read_email: { doing: "Reading an email", done: "Read an email", orb: "searching", node: "Read an email" },
  slack_list_channels: { doing: "Looking at your Slack channels", done: "Looked at your Slack channels", orb: "searching", node: "Slack channels" },
  zoom_list_meetings: { doing: "Looking at your Zoom meetings", done: "Looked at your Zoom meetings", orb: "searching", node: "Zoom meetings" },
  zoom_meeting_summary: { doing: "Reading a Zoom meeting summary", done: "Read a Zoom meeting summary", orb: "searching", node: "Zoom summary" },
  // Writing.
  googledocs_create_document: { doing: "Writing a Google Doc", done: "Wrote a Google Doc", orb: "composing", node: "Write a Doc", thing: "the document" },
  googledocs_append_text: { doing: "Adding to a Google Doc", done: "Added to a Google Doc", orb: "composing", node: "Add to a Doc", thing: "the added text" },
  notion_create_page: { doing: "Writing a Notion page", done: "Wrote a Notion page", orb: "composing", node: "New Notion page", thing: "the Notion page" },
  outlook_create_draft: { doing: "Saving a draft in Outlook", done: "Saved a draft in Outlook", orb: "composing", node: "Outlook draft" },
  slack_send_message: { doing: "Posting to Slack", done: "Posted to Slack", orb: "composing", node: "Slack post", thing: "the Slack message" },
  // Acting on something.
  googlesheets_update_cells: { doing: "Changing cells in a spreadsheet", done: "Changed cells in a spreadsheet", orb: "working", node: "Sheets cells", thing: "the cell change" },
  googlesheets_append_row: { doing: "Adding a row to a spreadsheet", done: "Added a row to a spreadsheet", orb: "working", node: "Sheets row", thing: "the new row" },
  notion_add_row: { doing: "Adding a row in Notion", done: "Added a row in Notion", orb: "working", node: "Notion row", thing: "the new Notion row" },
  zoom_create_meeting: { doing: "Scheduling a Zoom meeting", done: "Scheduled a Zoom meeting", orb: "working", node: "New Zoom meeting", thing: "the Zoom meeting" },
  notion_update_row: { doing: "Changing a row in Notion", done: "Changed a row in Notion", orb: "working", node: "Notion row change", thing: "the Notion row change" },
  // Working something out.
  split_amount: { doing: "Working out the shares", done: "Worked out the shares", orb: "solving", node: "Shares" },
  // Mastra's working memory (engine/src/mastra.ts): what the Mind keeps about the owner between chats.
  updateWorkingMemory: { doing: "Updating its memory", done: "Updated its memory", orb: "breathing" },
}

export const toolWords = (tool: string): ToolWords | undefined => TOOLS[tool]
