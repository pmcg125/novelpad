// VS Code 1.85 以 AMD namespace 注册工作区信任的配置。
// 从配置键追踪导出名称，同时支持正式包的 $ 名称和试用包的原始名称。
export function workspaceTrustDefault(workbench) {
  const exported = /\bexports\.([\w$]+)\s*=\s*(['"])security\.workspace\.trust\.enabled\2/.exec(workbench);
  if (!exported) return { off: false, detail: "找不到 security.workspace.trust.enabled 的导出定义" };

  const name = exported[1];
  const member = name.replace(/\$/g, "\\$");
  const registration = new RegExp(String.raw`\[\s*workspaceTrust(?:_\d+)?\s*\.\s*${member}\s*\]\s*:\s*\{`).exec(workbench);
  if (!registration) return { off: false, detail: `找不到 ${name} 的配置注册` };

  const start = registration.index + registration[0].length;
  // 编译后仍会保留注释。限定到布尔类型之后，避免把后续配置的 default 判给信任。
  const leadingTrivia = /^(?:\s|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/)*/;
  const properties = workbench.slice(start, start + 2048).replace(leadingTrivia, "");
  const type = /^type\s*:\s*(['"])boolean\1\s*,/.exec(properties);
  const value = type && /^default\s*:\s*(false|true|!0|!1)\s*[,}]/.exec(
    properties.slice(type[0].length).replace(leadingTrivia, ""),
  );
  if (!value) return { off: false, detail: `在 ${name} 的配置注册里找不到布尔默认值` };

  const off = value[1] === "false" || value[1] === "!1";
  return { off, detail: `default 解析为 ${value[1]}（${off ? "关闭" : "开启"}）` };
}

export function hasChineseLocaleTemplate(main) {
  return /(\\*)"locale\1"\s*:\s*\1"zh-cn\1"/.test(main) || /'locale'\s*:\s*'zh-cn'/.test(main);
}

export function hasProgramChineseDefault(main) {
  const selection = /\b(?:const|let|var)\s+locale\s*=\s*getNovelPadLocale\s*\(\s*argvConfig\s*\)/.exec(main);
  const resolver = /\bfunction\s+getNovelPadLocale\s*\([^)]*\)\s*\{([^{}]*)\}/.exec(main)?.[1];
  const nls = /\bnlsConfigurationPromise\s*=\s*getNLSConfiguration\s*\([^;]*,\s*locale\s*,\s*osLocale\s*\)/.exec(main);
  // esbuild can rename a local variable (e.g. locale2). Follow the same name in all branches.
  const chineseDefault = /\breturn\s+!\s*(\w+)\s*\|\|\s*\1\s*===\s*['"]zh['"]\s*\?\s*['"]zh-cn['"]\s*:\s*processZhLocale\(\s*\1\s*\)/;
  return Boolean(selection && nls && selection.index < nls.index && resolver && chineseDefault.test(resolver));
}
