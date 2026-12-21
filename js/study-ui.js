(function () {
  "use strict";

  function node(tag, value = "", className = "") {
    const element = document.createElement(tag);
    element.textContent = value;
    if (className) element.className = className;
    return element;
  }
  function button(label, click, className = "secondary-btn") {
    const element = node("button", label, className);
    element.type = "button";
    element.addEventListener("click", click);
    return element;
  }
  function renderExercise(host, card, { submit, actions, shuffle }) {
    const answerText = card.type === "choice" ? card.choices[card.correctIndex] :
      card.type === "pairs" ? card.pairs.map(([left, right]) => `${left} → ${right}`).join("；") : card.answers.join(" / ");
    const prompt = node("p", card.prompt, "quiz-stem");
    const feedback = node("div", "", "quiz-explain");
    feedback.hidden = true;
    feedback.setAttribute("role", "status");
    const form = node("form");
    const options = node("div", "", "study-options");
    const controls = node("div", "", "pocket-actions");
    const followup = node("div", "", "pocket-actions");
    let read = () => null;
    let submitted = false;
    const finish = (correct, answer) => {
      if (submitted) return;
      const detail = submit(correct, answer);
      if (detail === false) return;
      submitted = true;
      form.hidden = true;
      feedback.hidden = false;
      feedback.className = `quiz-explain ${correct ? "good" : "bad"}`;
      feedback.replaceChildren(node("b", correct ? "答对了" : "这次还没答出"), node("p", `参考：${answerText}`));
      if (card.explain) feedback.append(node("p", card.explain));
      if (detail) feedback.append(node("p", detail));
      actions?.(followup);
      followup.querySelector("button")?.focus({ preventScroll: true });
    };

    if (card.type === "text") {
      const input = node("input", "", "quiz-input");
      input.id = "studyAnswer";
      input.setAttribute("aria-label", "输入英文答案");
      input.placeholder = "输入你回想出的英文";
      input.setAttribute("autocapitalize", "off");
      input.setAttribute("spellcheck", "false");
      input.required = true;
      options.append(input);
      read = () => input.value.trim() || null;
    } else if (card.type === "choice") {
      for (const [i, choice] of card.choices.entries()) {
        const label = node("label", "", "quiz-opt");
        label.style.display = "flex";
        const radio = node("input");
        radio.type = "radio";
        radio.name = "studyChoice";
        radio.value = i;
        label.append(radio, node("span", choice));
        options.append(label);
      }
      read = () => {
        const checked = options.querySelector(":checked");
        return checked ? Number(checked.value) : null;
      };
    } else if (card.type === "pairs") {
      const selects = [];
      const order = shuffle(card.pairs.length);
      for (const [index, [left]] of card.pairs.entries()) {
        const label = node("label");
        const select = node("select");
        select.setAttribute("aria-label", `选择 ${left} 的配对`);
        select.id = `studyPair${index}`;
        const placeholder = node("option", "选择配对");
        placeholder.value = "";
        select.append(placeholder);
        for (const n of order) {
          const option = node("option", card.pairs[n][1]);
          option.value = n;
          select.append(option);
        }
        selects.push(select);
        label.append(node("span", left), select);
        options.append(label);
      }
      read = () => selects.every((select) => select.value !== "") ? selects.map((select) => Number(select.value)) : null;
    }

    if (card.type === "recall") {
      controls.append(button("想好后看释义", () => {
        feedback.hidden = false;
        feedback.replaceChildren(node("p", answerText));
        controls.replaceChildren(
          button("记得", () => finish(true, "remembered"), "primary-btn"),
          button("没想起来", () => finish(false, "forgot"))
        );
        controls.querySelector("button").focus({ preventScroll: true });
      }, "primary-btn"));
    } else {
      const apply = node("button", "提交答案", "primary-btn");
      apply.type = "submit";
      controls.append(apply, button("想不起来，看答案", () => finish(false, null)));
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const answer = read();
        if (answer === null) {
          feedback.hidden = false;
          feedback.textContent = "请先完成作答，或选择「想不起来，看答案」。";
          return;
        }
        finish(window.NceStudy.evaluate(card, answer), answer);
      });
    }
    form.append(options, controls);
    host.replaceChildren(prompt, form, feedback, followup);
  }

  window.NceStudyUI = { node, button, renderExercise };
})();
