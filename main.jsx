import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";

class Skyddsnat extends React.Component {
  constructor(props) { super(props); this.state = { err: null }; }
  static getDerivedStateFromError(err) { return { err }; }
  render() {
    if (this.state.err) {
      return React.createElement("div", { style: { fontFamily: "system-ui", padding: 24, textAlign: "center", color: "#1E2B27" } },
        React.createElement("h2", null, "Hoppsan, något gick fel"),
        React.createElement("p", { style: { color: "#5E6F69" } }, "Ladda om sidan så fortsätter allt som vanligt. Ingen data har gått förlorad."),
        React.createElement("button", {
          onClick: () => window.location.reload(),
          style: { marginTop: 12, padding: "10px 22px", borderRadius: 10, border: "none", background: "#2F5D51", color: "#fff", fontWeight: 700, fontSize: 15 }
        }, "Ladda om")
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById("root")).render(React.createElement(Skyddsnat, null, React.createElement(App)));
