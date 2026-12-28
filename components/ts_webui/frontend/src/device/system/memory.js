

// =========================================================================
//                         内存详情模态框
// =========================================================================

function servicePhaseLabel(phase) {
    return ["PLATFORM", "CORE", "HAL", "DRIVER", "NETWORK", "SECURITY", "SERVICE", "UI"].includes(phase) ? t('promptRepair.phase_' + phase) : t('common.unknown');
}

function userStateLabel(state) {
    const known = ["UNREGISTERED", "REGISTERED", "STARTING", "RUNNING", "STOPPING", "STOPPED", "ERROR", "Running", "Ready", "Blocked", "Suspended", "Deleted"];
    return known.includes(state) ? t('promptRepair.state_' + state) : t('common.unknown');
}

function showMemoryDetailModal() {
    router.navigation?.onDispose(hideMemoryDetailModal);
    return Tianshan.memory.show(t('system.memoryDetailTitle'), async () => {
        const result = await api.getMemoryDetail();
        if (result.code !== 0 || !result.data) throw new ApiOperationError(result,'memory.detail');
        return result.data;
    });
}
function hideMemoryDetailModal() { Tianshan.memory.hide(); }
function refreshMemoryDetail() { return Tianshan.memory.refresh(); }

// 导出全局函数

export { hideMemoryDetailModal, refreshMemoryDetail, servicePhaseLabel, showMemoryDetailModal, userStateLabel }
