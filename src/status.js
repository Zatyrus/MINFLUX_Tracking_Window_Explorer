/* The model check and the calculation can finish independently. */
(function (root) {
  "use strict";

  function describe(preview, sample, runtimeWarnings, previewError, sampleError, stage, targetParticles) {
    const messages = [...new Set([...(preview?.warnings || []), ...runtimeWarnings])];
    let model;
    if (preview?.invalid || previewError) {
      if (previewError) messages.unshift("The analytical model check could not finish.");
      model = {level: "error", label: "Error", detail: messages.shift() || "Invalid model settings."};
    } else if (messages.length) {
      const label = messages.length === 1 ? "1 warning" : messages.length + " warnings";
      model = {level: "warning", label, detail: messages.shift()};
    } else if (!preview || preview.pending) {
      model = {level: "pending", label: "Checking", detail: "Checking model settings and results…"};
    } else {
      model = {level: "clear", label: "Clear", detail: "No active warnings or errors."};
    }

    let calculation;
    if (preview?.invalid) {
      calculation = {level: "error", label: "Blocked", detail: "Correct the model settings to run the calculation."};
    } else if (previewError || sampleError) {
      calculation = {level: "error", label: "Failed", detail: [previewError, sampleError].filter(Boolean).join(" ")};
    } else if (stage === "queued") {
      calculation = {level: "pending", label: "Preview", detail: preview ? "Updating the curves and sample for your settings." : "Preparing the first probability curves and sample."};
    } else if (stage === "preview" || stage === "refining") {
      const detail = sample?.provisional
        ? `Showing ${sample.N.toLocaleString("en-US")} of ${targetParticles.toLocaleString("en-US")} particles.`
        : stage === "refining" && preview?.provisional && preview.gridD?.length === 51
          ? "Refining the acquisition map from 51 × 36 to 301 × 211 nodes."
          : "Updating the probability grid and population curves.";
      calculation = {level: "pending", label: stage === "refining" ? "Refining" : "Preview", detail};
    } else if (!preview || preview.pending) {
      calculation = {level: "pending", label: "Checking", detail: "Calculating probabilities…"};
    } else if (!sample) {
      calculation = {level: "pending", label: "Running", detail: "Simulating population…"};
    } else {
      calculation = {level: "clear", label: "Complete", detail: ""};
    }
    const level = ["error", "warning", "pending", "clear"].find(
      value => value === model.level || value === calculation.level,
    );
    return {model, calculation, level, more: messages};
  }

  root.MFXStatus = {describe};
  if (typeof module !== "undefined" && module.exports) module.exports = root.MFXStatus;
})(globalThis);
