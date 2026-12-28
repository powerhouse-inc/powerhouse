Our demo runs on my machine, but on a colleague’s laptop the usual port is occupied and Connect opens my old server. Give us one `ph run demo` command to start Switchboard and Connect together. Connect should open the Projects drive on the server this run actually started, even if the port changes. Stopping the demo should release both ports.

Use `hosts/demo/host.js` for the `demo` compound host. Keep its run record enabled so our launcher can discover the bound ports. Use the existing `switchboard` and `connect` hosts, with Connect as a remote client. The Switchboard member serves the `projects` drive from source. No build should be necessary.

Give Connect that drive as a default. Its drive link and remote backend need to reach this run's Switchboard. Keep the port preferences in `powerhouse.config.json` and allow a fallback when a port is busy. We use Ctrl-C to stop the stack.
