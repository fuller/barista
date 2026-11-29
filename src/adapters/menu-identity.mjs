export const LOCAL_CUSTOMIZATION_GUIDANCE = 'First select the LAST affirmative requested menu name/form. An explicitly requested full menu name is authoritative, including a specialty whose name contains with or ingredient words. Cold Brew with Nondairy Vanilla Sweet Cream Cold Foam names that exact offered specialty, not plain Cold Brew or Nondairy Vanilla Sweet Cream Cold Brew. Otherwise attached milk, flavor, syrup or foam requests modify the named base; do not expand them into another specialty. Cold brew with vanilla means Cold Brew plus a vanilla customization, not Vanilla Sweet Cream Cold Brew; never infer unspoken sweet cream. Preserve all original notes and final explicit corrections. ';
export const COFFEE_GROUP_GUIDANCE = 'A cup of black coffee, regular coffee, brewed coffee or iced coffee belongs to prepared Beverage. Orders for medium roast and dark roast coffee are prepared Beverage unless the source requests packaged coffee. Beans, grounds and VIA belong to packaged Coffee.';
export const CUP_SIZE_GUIDANCE = 'For an explicitly requested prepared-drink cup size, small means Tall, medium means Grande, and large means Venti. These words do not specify cup size when they describe roast, an ingredient amount, or a package. Use only an offered size code.';

export function buildMenuIdentityPacket({ group, text, questionProfile = 'lean-v10' }) {
    const choice = (instructions, criteria) => ({ type: 'choice', instructions, criteria });
    const identityQuestion = choice('Select the BASE MENU PRODUCT for the owning transcript only. Ignore count, size, and preparation/customization requests when identifying its base: those are retained separately and are not grounds to reject a known base product. Shaken Espresso means Iced Shaken Espresso (its standard base form). In coffee context American/Americana means Americano. Ordinary latte and Americano default Hot unless iced is explicitly requested. Select a known standard base confidently; unchanged only when no base menu product can be identified. Never let other cart products or unrelated clauses change the product of this owning transcript.', { unchanged: 'No unique exact menu match', ...Object.fromEntries(group.products.map(p => [p.identity, p.name + ' — ' + p.formCode])) });
    identityQuestion.instructions += ' Within this owning clause choose the LAST explicitly corrected base/form; earlier base mentions are superseded and explicitly negated forms are excluded. This remains one order unless a separate item count/action independently requests another item; extraction already separated independent requests. Preserve all original wording as notes, but select only the final corrected, non-negated base/form.';
    if (questionProfile === 'lean-v10') {
        identityQuestion.instructions = LOCAL_CUSTOMIZATION_GUIDANCE + identityQuestion.instructions;
        const defaultCoffee = group.products.find(product => product.productType === 'Beverage'
            && product.formCode === 'Hot' && product.name === 'Medium Roast - Pike Place® Roast');
        const darkRoast = group.products.find(product => product.productType === 'Beverage'
            && product.formCode === 'Hot' && product.name.startsWith('Featured Dark Roast - '));
        const icedCoffee = group.products.find(product => product.productType === 'Beverage'
            && product.formCode === 'Iced' && product.name === 'Iced Coffee');
        if (defaultCoffee)
            identityQuestion.instructions += ` When the order names only ordinary prepared coffee (coffee, black coffee, regular coffee, brewed coffee, hot coffee, or medium roast coffee), select ${defaultCoffee.identity} (${defaultCoffee.name} — Hot). Black describes serving without milk. An explicitly named roast, decaf request, product type or form overrides this default. For example, explicit Americano and packaged beans keep their own identity.`;
        if (darkRoast)
            identityQuestion.instructions += ` For a cup of dark roast coffee without an explicitly named roast, select ${darkRoast.identity} (${darkRoast.name} — Hot), the featured brewed dark roast.`;
        if (icedCoffee)
            identityQuestion.instructions += ` For plain iced coffee select ${icedCoffee.identity} (${icedCoffee.name} — Iced). Cold brew and iced Americano require those products to be explicitly requested.`;
    }
    const identityState = { transcript: text };
    return { state: identityState, questions: { identity: identityQuestion } };
}
const words = text => new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(word => Array.from(word).length >= 4));
export function buildBeverageSchedulingHint(products, groups) {
    const excluded = words(products.filter(p => p.productType !== 'Beverage').map(p => p.name).join(' '));
    const distinctive = new Set([...words(products.filter(p => p.productType === 'Beverage').map(p => p.name).join(' '))].filter(word => !excluded.has(word)));
    const beverageGroups = groups.filter(g => g.products.every(p => p.productType === 'Beverage'));
    return ({ text, clauseIndex, initiallyEmpty, draftEmpty, requests, remainingClauses }) => clauseIndex === 0 && initiallyEmpty && draftEmpty && requests + 3 * remainingClauses + 1 <= 20 && beverageGroups.length === 1 && [...words(text)].some(word => distinctive.has(word)) ? beverageGroups[0] : null;
}
