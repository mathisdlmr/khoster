/*
Copyright 2026.

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
*/

package controller

import (
	"context"
	"errors"
	"time"

	corev1 "k8s.io/api/core/v1"
	apierrors "k8s.io/apimachinery/pkg/api/errors"
	"k8s.io/apimachinery/pkg/api/meta"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/apis/meta/v1/unstructured"
	"k8s.io/apimachinery/pkg/runtime"
	ctrl "sigs.k8s.io/controller-runtime"
	"sigs.k8s.io/controller-runtime/pkg/client"
	logf "sigs.k8s.io/controller-runtime/pkg/log"

	khosterv1alpha1 "github.com/mathisdlmr/khoster/apps/operator/api/v1alpha1"
	"github.com/mathisdlmr/khoster/apps/operator/internal/resources"
)

// TenantReconciler turns a Tenant into its namespace, quota, limit range and network policy.
// Deleting the Tenant deletes the namespace through owner references, and everything in it with it.
type TenantReconciler struct {
	client.Client
	Scheme *runtime.Scheme
}

// +kubebuilder:rbac:groups=khoster.mdlmr.fr,resources=tenants,verbs=get;list;watch
// +kubebuilder:rbac:groups=khoster.mdlmr.fr,resources=tenants/status,verbs=get;update;patch
// +kubebuilder:rbac:groups=khoster.mdlmr.fr,resources=tenants/finalizers,verbs=update
// +kubebuilder:rbac:groups="",resources=namespaces;resourcequotas;limitranges,verbs=get;list;watch;create;update;patch;delete
// +kubebuilder:rbac:groups=cilium.io,resources=ciliumnetworkpolicies,verbs=get;list;watch;create;update;patch;delete

func (r *TenantReconciler) Reconcile(ctx context.Context, req ctrl.Request) (ctrl.Result, error) {
	log := logf.FromContext(ctx)

	tenant := &khosterv1alpha1.Tenant{}
	if err := r.Get(ctx, req.NamespacedName, tenant); err != nil {
		return ctrl.Result{}, client.IgnoreNotFound(err)
	}
	if !tenant.DeletionTimestamp.IsZero() {
		return ctrl.Result{}, nil
	}

	err := r.reconcileChildren(ctx, tenant)

	tenant.Status.Namespace = resources.NamespaceName(tenant.Name)
	tenant.Status.ObservedGeneration = tenant.Generation
	cond := metav1.Condition{Type: ConditionReady, Status: metav1.ConditionTrue, Reason: "Reconciled",
		Message: "namespace, quota and network policy are in place", ObservedGeneration: tenant.Generation}
	if err != nil {
		cond.Status, cond.Reason, cond.Message = metav1.ConditionFalse, "ReconcileError", err.Error()
		if errors.Is(err, errNotManaged) {
			cond.Reason = "Conflict"
		}
	}
	meta.SetStatusCondition(&tenant.Status.Conditions, cond)

	if statusErr := r.Status().Update(ctx, tenant); statusErr != nil {
		if apierrors.IsConflict(statusErr) {
			return ctrl.Result{RequeueAfter: time.Second}, nil // stale read, try again
		}
		return ctrl.Result{}, statusErr
	}
	if err != nil && !errors.Is(err, errNotManaged) {
		log.Error(err, "reconcile failed")
		return ctrl.Result{}, err // retried with backoff
	}
	return ctrl.Result{}, nil // a conflict needs a human, retrying will not fix it
}

func (r *TenantReconciler) reconcileChildren(ctx context.Context, t *khosterv1alpha1.Tenant) error {
	wantNS := resources.Namespace(t)
	ns := &corev1.Namespace{ObjectMeta: metav1.ObjectMeta{Name: wantNS.Name}}
	if err := ensure(ctx, r.Client, r.Scheme, t, ns, func() { mergeLabels(ns, wantNS.Labels) }); err != nil {
		return err
	}

	wantQuota := resources.ResourceQuota(t)
	quota := &corev1.ResourceQuota{ObjectMeta: metav1.ObjectMeta{Name: wantQuota.Name, Namespace: wantQuota.Namespace}}
	if err := ensure(ctx, r.Client, r.Scheme, t, quota, func() {
		mergeLabels(quota, wantQuota.Labels)
		quota.Spec = wantQuota.Spec
	}); err != nil {
		return err
	}

	wantLR := resources.LimitRange(t)
	lr := &corev1.LimitRange{ObjectMeta: metav1.ObjectMeta{Name: wantLR.Name, Namespace: wantLR.Namespace}}
	if err := ensure(ctx, r.Client, r.Scheme, t, lr, func() {
		mergeLabels(lr, wantLR.Labels)
		lr.Spec = wantLR.Spec
	}); err != nil {
		return err
	}

	wantNP := resources.NetworkPolicy(t)
	np := &unstructured.Unstructured{}
	np.SetGroupVersionKind(resources.CiliumNetworkPolicyGVK)
	np.SetName(wantNP.GetName())
	np.SetNamespace(wantNP.GetNamespace())
	return ensure(ctx, r.Client, r.Scheme, t, np, func() {
		mergeLabels(np, wantNP.GetLabels())
		np.Object["spec"] = wantNP.Object["spec"]
	})
}

// SetupWithManager sets up the controller with the Manager.
func (r *TenantReconciler) SetupWithManager(mgr ctrl.Manager) error {
	np := &unstructured.Unstructured{}
	np.SetGroupVersionKind(resources.CiliumNetworkPolicyGVK)
	return ctrl.NewControllerManagedBy(mgr).
		For(&khosterv1alpha1.Tenant{}).
		Owns(&corev1.Namespace{}).
		Owns(&corev1.ResourceQuota{}).
		Owns(&corev1.LimitRange{}).
		Owns(np).
		Named("tenant").
		Complete(r)
}
