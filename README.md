# Painpoint

A Chrome side panel that reads Reddit and tells you what people struggle with, how many said it, and what to build or fix.

It's free and runs on the Claude plan you already have, through [Claude Code](https://claude.com/claude-code) on your Mac. Each question uses some of your plan's limits.

Unofficial. Not made or endorsed by Anthropic or Reddit.

## Set up (once)

You need a Mac, Google Chrome, [Node.js](https://nodejs.org) and [Claude Code](https://claude.com/claude-code).

1. Download this folder and keep it somewhere permanent.
2. In Terminal, go to the folder and run `./install.sh`.
3. Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and pick the `extension` folder.
4. Click the Painpoint icon, then **Open Claude Code sign-in**.

## Use it

- **Find an app idea:** ask about a group of people, such as "What do night-shift nurses struggle with?"
- **Find a product to sell:** pick it at the top, then ask about something people buy, such as "What do people hate about travel pillows?"
- **Improve your product:** choose **Add your product** at the top, then ask why people quit, complain or won't pay.
- **Summarize a thread:** open one on Reddit, then open the panel.
- **Check the numbers:** open a reason and choose **See what all … people said** to read the comments behind it.
- **Share it:** choose **Save report** in the … menu for a page you can send or post.

## How it works

- For each question it makes up to 4 searches and reads up to 8 threads (up to 120 comments each) from the past year, in a tab you can watch.
- The extension counts people by username. Claude can't make up the numbers, though it does decide which comments fit each reason.
- A quote is only shown if it is word for word in a comment it read.
- It only reads. It has no way to vote, post or message, and it stops if Reddit asks you to sign in or prove you're human.

It reads a small sample, and Reddit users aren't everyone. Check the linked comments before you build something.

## Your data

- You sign in on Claude's own page. Painpoint never sees or stores your login.
- Your question, product details and the Reddit text it reads go to Claude. Usernames aren't sent.
- Products are saved in Chrome on your Mac. There is no Painpoint server.

You're responsible for following Reddit's and Anthropic's terms when you use it.

## Tests and removal

`node test/e2e.js` runs the tests against a pretend Reddit and Claude. To remove it, run `./install.sh --uninstall` and delete the extension in Chrome.
