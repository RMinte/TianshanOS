import { setFieldText } from "../../fieldText"

async function chooseVariable(title, choose, expression = false) {
    router.navigation?.onDispose(() => Tianshan.closeVariables());
    await Tianshan.pickVariable({title,choose,expression,
        hint:expression ? t('automationPage.configSourceFirst') : ''}, async () => {
        const result = await api.call('automation.variables.list', {
            include_value:false, include_meta:false
        }, 'GET');
        if (result.code !== 0) throw new ApiOperationError(result,'automation.variables.list');
        return result.data?.variables || [];
    });
}

async function showVariableSelectModal(targetInputId, mode = 'insert') {
    const input = document.getElementById(targetInputId);
    await chooseVariable(t('automation.selectVariableTitle'), name => {
        if (!input?.isConnected) return;
        const text = '$' + '{' + name + '}';
        const start = input.selectionStart ?? input.value.length;
        const end = input.selectionEnd ?? start;
        if (mode === 'replace') setFieldText(input, text);
        else setFieldText(input, text, {start, end});
        input.focus();
    }, true);
}

export { chooseVariable, showVariableSelectModal }
