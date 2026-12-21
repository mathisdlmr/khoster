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
	"fmt"
	"maps"
	"strings"
	"time"

	appsv1 "k8s.io/api/apps/v1"
	corev1 "k8s.io/api/core/v1"
	networkingv1 "k8s.io/api/networking/v1"
	"k8s.io/apimachinery/pkg/api/equality"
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

// AppReconciler turns an App into a Deployment, a Service and an Ingress, and reports the rollout in .status.
type AppReconciler struct {
	client.Client
	Scheme *runtime.Scheme
}

// +kubebuilder:rbac:groups=khoster.mdlmr.fr,resources=apps,verbs=get;list;watch
// +kubebuilder:rbac:groups=khoster.mdlmr.fr,resources=apps/status,verbs=get;update;patch
// +kubebuilder:rbac:groups=khoster.mdlmr.fr,resources=apps/finalizers,verbs=update
// +kubebuilder:rbac:groups=apps,resources=deployments,verbs=get;list;watch;create;update;patch;delete
// +kubebuilder:rbac:groups="",resources=services,verbs=get;list;watch;create;update;patch;delete
// +kubebuilder:rbac:groups=networking.k8s.io,resources=ingresses,verbs=get;list;watch;create;update;patch;delete
// +kubebuilder:rbac:groups=external-secrets.io,resources=externalsecrets,verbs=get;list;watch;create;update;patch;delete

func (r *AppReconciler) Reconcile(ctx context.Context, req ctrl.Request) (ctrl.Result, error) {
	log := logf.FromContext(ctx)

	app := &khosterv1alpha1.App{}
	if err := r.Get(ctx, req.NamespacedName, app); err != nil {
		return ctrl.Result{}, client.IgnoreNotFound(err)
	}
	if !app.DeletionTimestamp.IsZero() {
		return ctrl.Result{}, nil
	}

	var deploy *appsv1.Deployment
	err := validateApp(app)
	if err == nil {
		deploy, err = r.reconcileChildren(ctx, app)
	}

	app.Status = computeAppStatus(app, deploy, err)
	if statusErr := r.Status().Update(ctx, app); statusErr != nil {
		if apierrors.IsConflict(statusErr) {
			return ctrl.Result{RequeueAfter: time.Second}, nil // stale read, try again
		}
		return ctrl.Result{}, statusErr
	}
	if err != nil && !errors.Is(err, errNotManaged) && !errors.Is(err, errInvalidApp) {
		log.Error(err, "reconcile failed")
		return ctrl.Result{}, err
	}
	return ctrl.Result{}, nil
}

// errInvalidApp wraps spec errors that only a new commit can fix: no retry.
var (
	errInvalidApp       = errors.New("invalid App")
	errInvalidNamespace = fmt.Errorf("%w: an App must live in a tenant-* namespace", errInvalidApp)
	errInvalidHostname  = fmt.Errorf("%w: hostname must be <app>-<tenant>.mdlmr.fr", errInvalidApp)
)

// validateApp checks what the CRD schema cannot see (the namespace). The hostname is derived from the
// App and its tenant, so a tenant can neither take another tenant's address nor a homelab service's
// (argocd.mdlmr.fr...): defence in depth behind the API, which writes khoster-gitops.
func validateApp(app *khosterv1alpha1.App) error {
	tenant, ok := strings.CutPrefix(app.Namespace, resources.NamespacePrefix)
	if !ok || tenant == "" {
		return errInvalidNamespace
	}
	if app.Spec.Hostname != app.Name+"-"+tenant+".mdlmr.fr" {
		return errInvalidHostname
	}
	return nil
}

func (r *AppReconciler) reconcileChildren(ctx context.Context, app *khosterv1alpha1.App) (*appsv1.Deployment, error) {
	want := resources.Deployment(app)
	deploy := &appsv1.Deployment{ObjectMeta: metav1.ObjectMeta{Name: want.Name, Namespace: want.Namespace}}
	if err := ensure(ctx, r.Client, r.Scheme, app, deploy, func() {
		mergeLabels(deploy, want.Labels)
		selector := deploy.Spec.Selector // immutable once created
		deploy.Spec = want.Spec
		if selector != nil {
			deploy.Spec.Selector = selector
		}
	}); err != nil {
		return nil, err
	}

	wantSvc := resources.Service(app)
	svc := &corev1.Service{ObjectMeta: metav1.ObjectMeta{Name: wantSvc.Name, Namespace: wantSvc.Namespace}}
	if err := ensure(ctx, r.Client, r.Scheme, app, svc, func() {
		mergeLabels(svc, wantSvc.Labels)
		// Only the fields we own: clusterIP and friends are allocated by the apiserver.
		svc.Spec.Type = wantSvc.Spec.Type
		svc.Spec.Selector = wantSvc.Spec.Selector
		svc.Spec.Ports = wantSvc.Spec.Ports
	}); err != nil {
		return deploy, err
	}

	if err := r.reconcileSecrets(ctx, app); err != nil {
		return deploy, err
	}

	wantIng := resources.Ingress(app)
	ing := &networkingv1.Ingress{ObjectMeta: metav1.ObjectMeta{Name: wantIng.Name, Namespace: wantIng.Namespace}}
	err := ensure(ctx, r.Client, r.Scheme, app, ing, func() {
		mergeLabels(ing, wantIng.Labels)
		annotations := ing.GetAnnotations()
		if annotations == nil {
			annotations = map[string]string{}
		}
		maps.Copy(annotations, wantIng.Annotations)
		ing.SetAnnotations(annotations)
		ing.Spec = wantIng.Spec
	})
	return deploy, err
}

// reconcileSecrets keeps the ExternalSecret of the App while secretsRef is set, and deletes it
// (ESO then deletes the Secret, deletionPolicy Delete) once it is not. Never reads the Secret.
func (r *AppReconciler) reconcileSecrets(ctx context.Context, app *khosterv1alpha1.App) error {
	want := resources.ExternalSecret(app)
	es := &unstructured.Unstructured{}
	es.SetGroupVersionKind(resources.ExternalSecretGVK)
	es.SetName(want.GetName())
	es.SetNamespace(want.GetNamespace())
	if app.Spec.SecretsRef {
		return ensure(ctx, r.Client, r.Scheme, app, es, func() {
			mergeLabels(es, want.GetLabels())
			// ESO's webhook fills defaults (conversionStrategy...): rewriting the whole spec each
			// pass would bump the object and wake this controller again, forever.
			current, found := es.Object["spec"]
			if !found || !equality.Semantic.DeepDerivative(want.Object["spec"], current) {
				es.Object["spec"] = want.Object["spec"]
			}
		})
	}
	if err := r.Get(ctx, client.ObjectKeyFromObject(es), es); err != nil {
		return client.IgnoreNotFound(err)
	}
	if es.GetLabels()[resources.ManagedByLabel] != resources.ManagedByValue {
		return nil // not ours: left alone
	}
	return client.IgnoreNotFound(r.Delete(ctx, es))
}

// computeAppStatus derives the App status from its Deployment. Pure, unit-tested.
// observedImage only moves once a rollout has fully completed, so it always names the image being served.
func computeAppStatus(app *khosterv1alpha1.App, deploy *appsv1.Deployment, reconcileErr error) khosterv1alpha1.AppStatus {
	st := *app.Status.DeepCopy()
	st.ObservedGeneration = app.Generation
	st.URL = resources.URL(app)
	gen := app.Generation

	set := func(typ string, status metav1.ConditionStatus, reason, msg string) {
		meta.SetStatusCondition(&st.Conditions, metav1.Condition{
			Type: typ, Status: status, Reason: reason, Message: msg, ObservedGeneration: gen,
		})
	}

	if reconcileErr != nil {
		reason := "ReconcileError"
		switch {
		case errors.Is(reconcileErr, errNotManaged):
			reason = "Conflict"
		case errors.Is(reconcileErr, errInvalidNamespace):
			reason = "InvalidNamespace"
		case errors.Is(reconcileErr, errInvalidHostname):
			reason = "InvalidHostname"
		}
		set(ConditionReady, metav1.ConditionFalse, reason, reconcileErr.Error())
		set(ConditionProgressing, metav1.ConditionFalse, reason, reconcileErr.Error())
		return st
	}

	st.ReadyReplicas = deploy.Status.ReadyReplicas
	replicas := int32(1)
	if deploy.Spec.Replicas != nil {
		replicas = *deploy.Spec.Replicas
	}
	complete := deploy.Status.ObservedGeneration >= deploy.Generation &&
		deploy.Status.UpdatedReplicas == replicas &&
		deploy.Status.Replicas == replicas &&
		deploy.Status.AvailableReplicas == replicas

	var deadlineExceeded bool
	for _, c := range deploy.Status.Conditions {
		if c.Type == appsv1.DeploymentProgressing && c.Reason == "ProgressDeadlineExceeded" {
			deadlineExceeded = true
		}
	}

	switch {
	case complete:
		st.ObservedImage = deploy.Spec.Template.Spec.Containers[0].Image
		set(ConditionReady, metav1.ConditionTrue, "DeploymentAvailable", "the site is serving "+st.ObservedImage)
		set(ConditionProgressing, metav1.ConditionFalse, "RolloutComplete", "rollout complete")
	case deadlineExceeded:
		set(ConditionReady, metav1.ConditionFalse, "RolloutFailed", "the new version did not become ready in time")
		set(ConditionProgressing, metav1.ConditionFalse, "RolloutFailed", "progress deadline exceeded")
	default:
		set(ConditionReady, metav1.ConditionFalse, "RollingOut", "waiting for the new version to become ready")
		set(ConditionProgressing, metav1.ConditionTrue, "RollingOut", "rollout in progress")
	}
	return st
}

// SetupWithManager sets up the controller with the Manager.
func (r *AppReconciler) SetupWithManager(mgr ctrl.Manager) error {
	es := &unstructured.Unstructured{}
	es.SetGroupVersionKind(resources.ExternalSecretGVK)
	return ctrl.NewControllerManagedBy(mgr).
		For(&khosterv1alpha1.App{}).
		Owns(&appsv1.Deployment{}).
		Owns(es).
		Owns(&corev1.Service{}).
		Owns(&networkingv1.Ingress{}).
		Named("app").
		Complete(r)
}
