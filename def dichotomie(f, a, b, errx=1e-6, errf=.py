import numpy as np
print("bonjour")
def dichotomie(f, xmin, xmax, precx):
    """
    Recherche d'une racine de f dans l'intervalle [xmin, xmax] par la méthode de dichotomie.
    
    :param f: fonction continue pour laquelle on cherche une racine
    :param xmin: borne inférieure de l'intervalle
    :param xmax: borne supérieure de l'intervalle
    :param precx: précision souhaitée sur x
    :return: approximation de la racine
    """
    n = 0
    xn = (xmin + xmax) / 2
    errx = abs(xmax - xmin) / 2
    if f(xmin) * f(xmax) >= 0:
        raise ValueError("La fonction doit avoir des signes opposés aux bornes xmin et xmax.")
    
    while (xmax - xmin) / 2 > precx:
        if f(xn) == 0:
            return xn  # xn est une racine exacte
        elif f(xmin) * f(xn) < 0:
            xmax = xn  # La racine est dans [xmin, xn]
        else:
            xmin = xn  # La racine est dans [xn, xmax]
        n += 1

    
    return xn, n, errx # Retourne la moyenne comme approximation de la racine

f1 = lambda x: np.exp(-x) - (x**2)/100
f2 = lambda x: x
print(dichotomie(f1, 2, 3, 1e-3))

print("bonjour")

def calcul_qn_newton(df,xn):
    return(df(xn))
#algorythme pour la methode de newton et la recherche de racine
def newton(f,df,xstart,prec,nmax=100):
    x0, x1 = xstart,xstart
    q0 = calcul_qn_newton(df,x0)
    n , errx = 0, np.inf
    erry = f(x0)
