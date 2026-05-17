import { definePluginEntry } from "./api.js";
import { registerStockTools } from "./src/plugin.js";

export default definePluginEntry({
  id: "stock-tools",
  name: "Stock Tools",
  description: "Stock monitor and read-only TongHuaShun account inspection skills.",
  register: registerStockTools,
});
