# Security

Please don't report a security problem in a public issue.

Report it privately on GitHub: open the repo's **Security** tab and choose **Report a vulnerability**. Tell us what you did, what happened, and which version you used (Settings › About).

Only the latest version gets security fixes during the beta.

## How Declar protects your computer

- It listens only on your own computer (127.0.0.1).
- It has no accounts and never asks for your agent's or GitHub's password. Both use their own sign-in.
- To show your components live, it runs a copy of your app, after you say yes once for that project. On a Mac, it limits what that copy can read and connect to. That lowers the risk, but it isn't a guarantee. On other computers the copy has no such limits, and Declar tells you so before you say yes. Only open apps you trust.
- When pages need a sign-in, you sign in yourself in a window Declar opens. Declar keeps that sign-in in memory only, for that app, until it closes.
- Agents can draft changes. Applying and publishing are yours to do.
- Publish opens a draft pull request. If your project isn't on GitHub yet, it first creates the repo, private unless you choose public, and pushes your code to it. After that, it never pushes to main.
