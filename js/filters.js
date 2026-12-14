export const triState = {
  neutral: 0,
  included: 1,
  excluded: 2
};

export function createTriStateFilter(containerId, values, getLabel = String) {
  const container = document.getElementById(containerId);
  container.replaceChildren();
  const state = new Map();

  values.forEach((value) => {
    const key = String(value);
    state.set(key, triState.neutral);
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.value = key;
    button.textContent = getLabel(value);
    button.addEventListener("click", () => {
      const next = (state.get(key) + 1) % 3;
      state.set(key, next);
      button.classList.toggle("filter-selected", next === triState.included);
      button.classList.toggle("filter-excluded", next === triState.excluded);
      button.setAttribute("aria-pressed", next === triState.included ? "true" : "false");
      container.dispatchEvent(new CustomEvent("filterchange"));
    });
    container.append(button);
  });

  return {
    getState: () => new Map(state),
    matches(movieValues) {
      const selected = [...state.entries()].filter(([, value]) => value !== triState.neutral);
      const actual = new Set(movieValues.map(String));
      for (const [key, mode] of selected) {
        if (mode === triState.included && !actual.has(key)) return false;
        if (mode === triState.excluded && actual.has(key)) return false;
      }
      return true;
    }
  };
}
