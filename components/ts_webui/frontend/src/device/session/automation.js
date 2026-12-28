/**
 * 关闭模态框
 */
function closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) {
        modal.dataset.configurationClosed = 'true';
        if (modalId.startsWith('widget-')) return Tianshan.dismissHomeDialog(modal);
        modal.inert = true;
        modal.classList.remove('show', 'active');
        modal.classList.add('closing');
        setTimeout(() => {
            if (!modal.isConnected || modal.classList.contains('show') || modal.classList.contains('active')) return;
            if(modalId==='host-edit-modal')Tianshan.hostPanel(null);
            else if (modalId === 'automation-config-modal') Tianshan.backupState(null);
            else if (modalId === 'add-rule-modal') Tianshan.ruleEditor.clear();
            else if (['source-edit-modal','add-source-modal'].includes(modalId)) Tianshan.sourceEditor(null);
            else if (modalId==='action-modal') Tianshan.actionFields(null);
            else if (modalId==='image-select-modal') Tianshan.actionImages(null);
            else modal.remove();
        }, 180);
    }
}

export { closeModal }
