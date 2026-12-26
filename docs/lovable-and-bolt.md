# If your app is in Lovable or Bolt

Declar works on a copy of your app on your computer. GitHub passes changes between that copy and Lovable or Bolt, so start by connecting your project to GitHub.

You need a free [GitHub](https://github.com) account, [GitHub Desktop](https://desktop.github.com), [Git](https://git-scm.com), [Node](https://nodejs.org), and Claude Code or Codex.

1. **Connect your project to GitHub.** In Lovable, open **More › Developer › Git › GitHub** and click **Connect** (the first time, the button says **Add connection**). In Bolt, click the GitHub icon at the top right and choose **Log in to GitHub**. Install its GitHub app through the **Configure the GitHub App** link, then name your repository and click **Create repository**. If GitHub asks which repositories to allow, choose **Only select repositories**.
2. **Copy it to your computer.** In GitHub Desktop, choose **File › Clone Repository**, pick your project and click **Clone**.
3. **Open Declar.** In GitHub Desktop, press **Ctrl** and the backtick key (above Tab on most keyboards). A terminal opens in your project's folder. Type `npx declarapp` and press Enter. Or open the copied folder in Claude Code and paste [the prompt from the README](../README.md#try-it).
4. **Send your changes back.** In Declar, click **Publish**, then **Create draft PR**, then **Open on GitHub**. Click **Ready for review**, **Merge pull request** and **Confirm merge**. Open your project in Lovable or Bolt and wait about a minute for the change to appear. If Lovable says **Preview is out of date**, click **Update preview**. In Lovable, your live site changes only when you publish it there again.

After you merge, or change the app in Lovable or Bolt, click **Fetch origin** and then **Pull origin** in GitHub Desktop before you go back to Declar.

A downloaded zip works too, once you run `git init` in its folder. But changes you make to it don't go back to Lovable or Bolt.
