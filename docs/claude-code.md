# Set up Claude Code

How to add the Atlas plugin to Claude Code and sign in to the Atlas MCP server on Azure. The Entra app it signs in
with is set up once, in `docs/deploy.md` (step 5).

1. **Unzip** `plugin.zip` into any folder, for example `~/Tools`. You get `~/Tools/atlas/`.
2. **Add the folder.** Type `/plugins` in the Claude Code prompt box. On the **Marketplaces** tab, enter the path of
   the `atlas` folder. On the **Plugins** tab, install **atlas**. In a terminal instead:
   `claude plugin marketplace add ~/Tools/atlas`, then `claude plugin install atlas@atlas`.
3. **Behind a company proxy only.** If your computer reaches the internet through a proxy (on Windows: **Settings →
   Network & internet → Proxy**), Claude Code must use it for the sign-in too, or Microsoft refuses it. Add this to
   `~/.claude/settings.json` (`C:\Users\<you>\.claude\settings.json` on Windows) with your proxy's address and
   port, then close and reopen VS Code. `NO_PROXY` keeps Claude Code itself, the Atlas server and your computer off
   the proxy, as today.

   ```json
   {
     "env": {
       "HTTPS_PROXY": "http://<address>:<port>",
       "NO_PROXY": "localhost,127.0.0.1,.appserviceenvironment.net,.anthropic.com,.claude.ai,.claude.com"
     }
   }
   ```

4. **Sign in.** Type `/mcp`, pick **atlas**, choose **Authenticate** and sign in with your Microsoft work account.
   `/mcp` then shows atlas as connected. On the local server (`uv run scripts/run_local.py`) there is no sign-in.

After you unzip a newer `plugin.zip` over the same folder, run `/reload-plugins`. If you move the folder, remove the
`atlas` marketplace and add the folder again. If `/mcp` still says atlas needs authentication, the **Sign-in logs** of
the `gds-atlas-claude-code` app in Entra (tab **User sign-ins (non-interactive)**) say why.
